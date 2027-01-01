import { finite, clampNumber, distSqXZ } from '../core/math.js';
import { isLagrangeSlingshot } from './lagrangeCrucible.js';
// PQ-009 / SF-09: contact momentum -> combat and control consequences.
//
// Physics owns contact solving and publishes bounded momentum receipts. This system translates
// those receipts into setup/payoff combat without ever writing velocity, hull, heat, economy, or
// save state directly: control crosses physicsAuthority, damage crosses the combat kernel, and
// transient episode/control state stays outside the entity graph.
import { liveSwarmIronMaw } from '../combat/capitalBossGeometry.js';
import { currentChainWreckWitness, HAUL_BALL_TAG, HAUL_THROW_TAG, isThrownMassTag } from '../combat/killCausality.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { ROCK_STREAM_FRONT } from '../data/environmentalMachinery.js';
import { ADVENTURE_ARENA_SITE_RADIUS, ADVENTURE_ARENA_WORLD_SITES } from '../data/adventureArenaSites.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { isRecovering, readTumbleStatus } from '../combat/tumbleStatus.js';
import { bodyLife, evidenceForConsequenceLive } from '../combat/stuntEvidence.js';
import {
  ASSIST_CHAIN_MAX_HOPS,
  COLLISION_CONSEQUENCE_LIMITS,
  HEAVY_AS_TERRAIN_MASS,
  hitstunAttackerMassForCollision,
  isPlayerOwnedActor,
  isWorldHitstunBody,
  holdImpulseProvenance,
  IMPULSE_PROVENANCE_MAX_AGE_TICKS,
  isKickStampSpent,
  markKickStampSpent,
  PROJECTILE_HULL_LAW,
  transferCollisionAssist,
  measureHitLeverArm,
  publishHitstunImpulse,
  readKickStamp,
  readPlayerAssistChain,
  readRecentImpulseProvenance,
  readRecentImpulseProvenanceHistory,
  recordImpulseProvenance,
  resolveCollisionConsequence,
  resolveCollisionLaw,
  wallBankDeltaV,
  collisionSurface,
  signedHitSide,
  stampAssistChain,
} from '../combat/impulseKernel.js';
import { appendCombatTrace } from '../combat/trace.js';
import { pilotHas } from '../data/pilotTree.js';
import { telekinesisDeltaV, telekinesisEligible, telekinesisLevelFor, TELEKINESIS_ORBIT_THROW_BOXES } from '../data/telekinesis.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { holdLentSpeed } from '../core/flight/lentSpeed.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { isRepairCanisterEntity } from '../core/pickupKind.js';
import { isBilletStrike } from '../data/foundryArenaPlan.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { passageLoadSurface } from '../world/passageBank.js';
import { takeSlagImpact } from '../combat/passageTraps.js';
import { occupantGenerationOf } from '../core/entity.js';
import { friendHoldNoHurt } from '../core/friendHoldFlag.js';
import {
  isPloughing, trackPloughReleases, ploughKill, spendPloughCarry, PLOUGH_MIN_SPEED,
} from '../combat/ploughFlight.js';
import {
  askHaulVelocity, haulNoHurt, haulStrengthNow, haulVelocityBefore, isHaulPrey, noteHaulHit, noteHaulScrap, readHaul, rememberHaulVelocity,
  ownBodyOf,
} from '../combat/haulState.js';
import { HAUL, haulBreaks, haulCarry } from '../data/haul.js';
import { pilotLaunching } from '../combat/pilotStrike.js';
import { BLOW_CLOSING } from '../core/flight/bow.js';
import { armBlade, BLADE_SPARES, bladeContact, bowArmedNow, glanceOff, ordinaryBowArmed, plateTakesIt, rememberBladeVelocity, slipOff } from '../combat/ramBlade.js';
import { bracedHeftOf, broadsideShot, hullLetGo, stepHullTricks } from '../combat/hullTricks.js';
import { relayBurn } from '../combat/statuses.js';
import { ensureCombatant } from '../combat/runtime.js';
import { swarmRunRank, SWARM_RANK_TRAITS, SWARM_RANK_FLAME_ID, SWARM_RANK_KNOCK_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_BOUNCE_ID,
  SWARM_KNOCK_ON_RANK, swarmPairLive } from '../data/swarmRanks.js';
import { adventureFittedRank } from '../data/pilotAdventure.js';
import { collectAttackModifiers } from '../combat/adventureAttackReaders.js';
import { cryoLockStacksFromRuntime } from '../combat/cryoLock.js';
import { shatterFrozen } from '../combat/emergentPrimitives.js';
import { combatantRuntimeForEntity } from '../combat/runtime.js';
import {
  armCapturedSlam,
  clearPendingSlam,
  closingSpeedFromImpact,
  consumeBreakup,
  consumePendingSlamIfFresh,
  hotDebrisContactScale,
  holdAttachedPlatingLifetimes,
  isSlamFractureCandidate,
  observeFracturePiece,
  pilotRammed,
  retireFractureLife,
  reserveFracture,
  noteLethalBlow,
  notePendingSlam,
  releaseFractureLedger,
  restoreCollisionTearOffs,
  spawnCollisionTearOff,
  spawnShatterShards,
} from './hullFracture.js';
import { hullClassForMass, OVERKILL_ORIGIN_KINDS } from '../data/hullFractureSeams.js';

export const COLLISION_CONSEQUENCE_PAIR_COOLDOWN_TICKS = 12;

// The Swarm Iron Maw's pressure clock is meaningful only while its hull is a player-owned
// resource. Ordinary collision law lets an uncaused or room-caused slam take a hull share;
// for the Maw that reads as the boss grinding itself down while the pilot waits. Player-rooted
// collision credit still pays in full through the normal provenance/assist-chain path.
export function mawCollisionDamageAllowed(state, target, other, receipt) {
  const fight = liveSwarmIronMaw(state);
  if (!fight || !target || target.id !== fight.bossId) return true;
  if (isPlayerOwnedActor(state, receipt?.provenance?.actorId)) return true;
  return readPlayerAssistChain(other, state, OBSERVE_ONLY) != null;
}

// ── FB-090 owner-local quiet latch ─────────────────────────────────────────────
// Impact handlers refill the contact queue. Fracture lifetimes follow the
// world's entity receipts, so there is no second debris sweep to wake here.
function publishConsequenceQuiet(state, latched) {
  const rt = state.collisionConsequenceRuntime || (state.collisionConsequenceRuntime = {});
  rt.quietLatched = !!latched;
}

// MASS FLAIL RIG tuning: the flail needs a real load before it reads as one, then pays out
// linearly in towed tonnes. At +400 t the strike is doubled; past +560 t it caps at 2.4 —
// below the ram plate's own clamp, so the two verbs never collapse into one number.
const TOW_FLAIL_MIN_MASS_T = 100;
const TOW_FLAIL_MASS_PER_POINT = 400;
const TOW_FLAIL_MAX_MULT = 2.4;

const DAMAGEABLE_MOTION = new Set(['ship', 'drone']);
const OBSERVE_ONLY = Object.freeze({ observeOnly: true });
const FORGE = ADVENTURE_ARENA_WORLD_SITES.find((site) => site.law === 'ricochet');
const FORGE_LOADS = new Set(['asteroid', 'rock', 'boulder', 'chunk', 'debris', 'wreck']);
// Space the sound and glint across a seam that produces several contacts.
const WALL_STING_COOLDOWN_TICKS = 30;

// fh2-u-station-parts: the anchored station fuel tank is a payload body, but it is a breakable
// structure — rams and thrown bodies hurt it through the ordinary collision law (the wreck
// branch below), never through a station-part damage rule of its own. Wrecks stay invuln.
function isStationPartTankBody(entity) {
  return !!entity && entity.type === 'payload'
    && entity.data?.stationPartId === 'fuelTank' && entity.data?.stationPartWreck !== true;
}

function needsImpactResolution(body, state) {
  return DAMAGEABLE_MOTION.has(body.type) || body.type === 'wreck' || isStationPartTankBody(body)
    || body.id === state.playerId || !!readKickStamp(body, state);
}

// OVH-01c1 review — the heavy-gun mistake. A kick stamp is the kick verb, not "any bullet with
// impulse": Pew's heaviest round carries 126 and a Hose stream 12, while Needle starts at 168
// and Boom at 150. At 140 the light streams can never stun-lock a hull or feed the Bruiser
// chain, and Thump/Needle/Boom keep the kick the families promise.
export const PILOT_KICK_MIN_IMPULSE = 140;
/** Speeds (wu/s) a struck ship leaves at: Knockback 3 and the STRIKE pair. */
const KNOCK_ON_SPEED = 95;
const STRIKE_SPEED = 160;
// A boss can be wall-splatted or billiarded but never one-shot: the structural route pays at
// most this many hull points, so the champion still takes repeated skilled contacts to fall.
export const PILOT_BOSS_STRUCTURAL_CHUNK = 250;
const RESOLVE_PENDING_CRAFT_CONTACT_EVENT = 'collisionConsequences:resolvePendingCraftContact';

// A hard hit can shed plating once in a hull's life.
const TEAROFF_MIN_DEBRIS_COUNT = 10;
const TEAROFF_SECOND_PIECE_COUNT = 14;

// OVH-01c1 — the canonical Thump kick for juggernaut_shoulder_check: the medium concussion
// cannon's authored impulsePerHit (read live so a data retune follows it).
const PILOT_THUMP_KICK_MOMENTUM = (() => {
  const def = WEAPON_BY_ID.get('wpn_concussion_cannon_m');
  return Number.isFinite(def && def.impulsePerHit) ? def.impulsePerHit : 920;
})();

// Compile once per release. Every projectile gets its own spendable pierce and bounce.
export function thrownCarrySnapshot(state) {
  // A Swarm throw uses only the draft. Adventure's compiler already merges
  // capped pilot ranks with the current hull's removable rigs.
  const run = state.run;
  const swarm = run?.kind === 'survival' || run?.ruleset === 'swarm';
  const ship = !swarm && state.entities?.get(state.playerId);
  const traits = ship ? collectAttackModifiers(state, ship) : null;
  const rank = (id) => {
    if (swarm) return swarmRunRank(run, id);
    const trait = SWARM_RANK_TRAITS[id];
    if (!trait || !traits) return adventureFittedRank(state.player?.pilot, id);
    for (const [key, value] of traits) if (key === trait) return value;
    return 0;
  };
  return { flame: rank(SWARM_RANK_FLAME_ID), knock: rank(SWARM_RANK_KNOCK_ID),
    pierce: rank(SWARM_RANK_PIERCE_ID), bounce: rank(SWARM_RANK_BOUNCE_ID),
    expiresTick: (state.tick | 0) + 240 };
}

export function stampThrownCarry(state, body, batch = null) {
  body.carry = batch ? { ...batch } : thrownCarrySnapshot(state);
  const bodies = state.thrownCarryBodies || (state.thrownCarryBodies = new Map());
  bodies.set(body, body.occupantGeneration);
}

// A deliberate release changes hands. Grabbing a live projectile or breaking
// a line leaves its earlier damage and thrower alone.
export function stampPlayerThrow(state, body) {
  const data = body.data ||= {};
  data.thrownByPlayerUntil = (Number(state.simTime) || 0) + 4;
  data.lastThrowerId = state.playerId;
  strikeDepth.delete(body);
  stampThrownCarry(state, body);
}

// Impact provenance can be replaced (or age out) mid-flight. Only a fresh
// throw resets the three hand-offs, even if another shot nudges the load.
const strikeDepth = new WeakMap();
export function strikeHop(state, body, stamp) {
  if (body.data?.lastThrowerId !== state.playerId || !(body.data.thrownByPlayerUntil >= state.simTime)
    || !isSwarmRun(state) || !swarmPairLive(state.run, 'strike')) return 0;
  const hit = strikeDepth.get(body);
  const depth = Math.max(hit && hit.life === body.occupantGeneration ? hit.depth : 0, stamp?.kickHops || 0);
  return depth < 3 ? depth + 1 : 0;
}

// A promoted survivor can still be touching the body that just launched it.
// Keep the original contact cooldown across the change of solver, by life.
function repeatedStrike(target, other, tick) {
  const hit = strikeDepth.get(target);
  return hit?.source === other && hit.life === target.occupantGeneration && hit.generation === other.occupantGeneration
    && tick - hit.tick < COLLISION_CONSEQUENCE_PAIR_COOLDOWN_TICKS;
}

const driving = new WeakMap();
// A ship breaking on the plow this instant, and the velocity the plow gives what is left of it.
const bursting = new WeakMap();

// Both full contacts and Blood hand off a live hull after the ordinary
// bounce. Add one reference-box kick along the contact normal. Leave its
// sideways motion, actual mass and the player's Strong Mind rank intact.
export function pileDriverThrow(state, target, nx, nz, tick) {
  if (!pilotHas(state, 'evolution_pile_driver') || !telekinesisEligible(target, state.playerId)
    || (nx === 0 && nz === 0)) return false;
  const speed = telekinesisDeltaV(telekinesisLevelFor(state), TELEKINESIS_ORBIT_THROW_BOXES, target);
  const momentum = speed * positiveMass(target);
  const impulse = { x: nx * momentum, z: nz * momentum };
  if (!(momentum > 0 && queuePhysicsImpulse(target, impulse))) return false;
  recordImpulseProvenance(target, {
    actorId: state.playerId, weaponId: null, tag: 'pilot_pile_driver', appliedTick: tick,
    magnitude: momentum, by: state.playerId, at: finite(state.simTime), impulse, kickHops: 0,
  });
  stampPlayerThrow(state, target);
  return true;
}

function activeThrownCarry(state, body, settling = false) {
  const carry = body && body.carry;
  if (!carry) return null;
  // Only prune by speed at the step boundary. Contact publication reads the
  // solved velocity: the hit which stopped this body still earned its traits.
  if (state.thrownCarryBodies?.get(body) !== body.occupantGeneration
    || state.tick >= carry.expiresTick || (settling && state.tick > carry.expiresTick - 240
      && Math.hypot(Number(body.vel?.x) || 0, Number(body.vel?.z) || 0) < PLOUGH_MIN_SPEED)) {
    body.carry = undefined;
    return null;
  }
  return carry;
}

function igniteCarriedHit(state, kernel, target, flame) {
  if (target.alive === false || target.hull <= 0 || !kernel.statuses || !kernel.catalog
    || state.entities.get(target.id) !== target) return;
  const runtime = ensureCombatant(state, target, kernel.catalog);
  const ignited = kernel.statuses.schedule(target, runtime, {
    id: 'status_burning', stacks: 1, durationTicks: (3 + 2 * (flame - 1)) * 60,
  }, { attackerId: state.playerId, actionId: null, sustainedBurn: true });
  // CARRY-RELAY: the struck body was launched by this impact — register it as a relay
  // source so its own next hard impact passes only its remaining burn onward.
  if (ignited?.ok && typeof kernel.statuses.noteCarriedLaunch === 'function') {
    kernel.statuses.noteCarriedLaunch(target, state.tick, state.playerId);
  }
}

export const collisionConsequences = {
  id: 'collisionConsequences',
  name: 'collisionConsequences',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.registry = ctx.registry;
    this.helpers = ctx.helpers || {};
    this._creditThrow = (body, speed, tag) => this._throwAsPilot(body, speed, tag, nonNegativeTick(this.state.tick));
    restoreCollisionTearOffs(this.state);
    this._pairTicks = new Map();
    this._pendingCraftContacts = new Map();
    this._wallBanks = new WeakMap();
    this._unsubs = [];
    if (this.bus && typeof this.bus.on === 'function') {
      this._unsubs.push(this.bus.on('physics:impact', (payload) => this._onImpact(payload || {})));
      this._unsubs.push(this.bus.on('physics:contactsCompleted', (payload) => {
        if (payload?.backend === 'rapier-dynamic') this._resolveOrchardContactsAtTick(payload.tick);
      }));
      this._unsubs.push(this.bus.on('tether:whipImpact', (payload) => this._onWhipImpact(payload || {})));
      this._unsubs.push(this.bus.on(RESOLVE_PENDING_CRAFT_CONTACT_EVENT,
        (payload) => this._resolvePendingCraftContact(payload || {})));
      this._unsubs.push(this.bus.on('entity:spawned', p => {
        observeFracturePiece(this.state, p.entity);
        // Born inside a haul break: a half or a frozen shard of that ship, or the charge cell it dropped.
        if (this._breakingHaul && !DAMAGEABLE_MOTION.has(p.entity.type)) noteHaulScrap(this.state, this._breakingHaul, p.entity);
      }));
      // A ship that breaks into no halves gets its one wreck after the kill, and only this names it.
      this._unsubs.push(this.bus.on('wreck:settled', p => {
        this._sendPieces(p);
        // Only the leading fragment of this ram goes flying. Throwing the
        // rear half through its mate would destroy both on their first step.
        const victim = entityById(this.state, p.victimId);
        const drive = driving.get(victim);
        if (drive && drive.life === victim.occupantGeneration) {
          let front = -Infinity;
          for (const id of p.pieceIds) {
            const part = entityById(this.state, id);
            if (!part?.pos || part.type !== 'wreck' || part.alive === false) continue;
            const lead = part.pos.x * drive.dir.x + part.pos.z * drive.dir.z;
            if (lead > front) { front = lead; drive.piece = part; }
          }
        }
        const core = p.coreId == null ? null : entityById(this.state, p.coreId);
        if (!core || (core.occupantGeneration ?? null) !== p.coreGen) return;
        for (const id of p.pieceIds) {
          const piece = entityById(this.state, id);
          if (piece) noteHaulScrap(this.state, core, piece);
        }
      }));
      this._unsubs.push(this.bus.on('entity:destroyed', p => retireFractureLife(this.state, p.entity)));
      this._unsubs.push(this.bus.on('ship:dash', p => {
        // The blade is on the nose: a kick to the side or back does not swing it.
        if (p?.shipId === this.state.playerId && !(Math.abs(p.angle) > 1)) armBlade(this.state, entityById(this.state, p.shipId));
      }));
      // The heavy hulls' tricks (src/combat/hullTricks.js) that start on a shot and on a let-go.
      this._unsubs.push(this.bus.on('combat:fire', p => {
        if (p?.ownerId === this.state.playerId) this._hullTrick(broadsideShot(this.state, p.dir, this.helpers, this._creditThrow));
      }));
      this._unsubs.push(this.bus.on('tether:released', p => this._hullTrick(hullLetGo(this.state, p?.targetId))));
      this._unsubs.push(this.bus.on('combat:damage', (payload) => this._onCombatDamage(payload || {})));
      const onRunRestored = () => {
        this._resetTransientState();
        restoreCollisionTearOffs(this.state);
      };
      this._unsubs.push(this.bus.on('save:loaded', onRunRestored));
      this._unsubs.push(this.bus.on('game:started', onRunRestored));
      this._unsubs.push(this.bus.on('game:newGame', onRunRestored));
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    releaseFractureLedger(this.state);
    this._resetTransientState();
  },

  update(dt, state) {
    if (state?.mode === 'flight') holdAttachedPlatingLifetimes(state, dt);
    if (state?.mode === 'flight') trackPloughReleases(state);
    if (state?.thrownCarryBodies) {
      for (const body of state.thrownCarryBodies.keys()) {
        if (body.alive === false || !activeThrownCarry(state, body, true)) {
          body.carry = undefined;
          state.thrownCarryBodies.delete(body);
        }
      }
    }
    if (!state || state.mode !== 'flight') return;
    const hasQueuedWork = this._pendingCraftContacts.size > 0;
    publishConsequenceQuiet(state, !hasQueuedWork);
    if (hasQueuedWork) this._resolveStrandedCraftContactsBefore(nonNegativeTick(state.tick));
    this._hullTrick(stepHullTricks(state, dt, this.helpers, this._creditThrow));
    this._part(state);
    // Last, and before physics: this is the speed the haul takes into the coming step.
    rememberHaulVelocity(state);
    this._hullTrick(rememberBladeVelocity(state));
  },

  _onImpact(payload) {
    const state = this.state;
    if (!state || state.mode !== 'flight' || payload.consequenceKernelVersion !== 1) return;
    const a = entityById(state, payload.aId);
    const b = entityById(state, payload.bId);
    if (!a || !b) {
      const body = a || b;
      if (body?.type === 'ship' || body?.type === 'drone') {
        const slam = takeSlagImpact(this, body, payload);
        if (slam) this._routeImpactDamage(body, slam.rib, slam.receipt);
        return;
      }
      // Rhea's catcher returns its own released tank. Keep the dressing out
      // of damage, assists and the ordinary two-entity consequence path.
      const face = passageLoadSurface(state, body, payload);
      const impact = face && this.registry?.get?.('physics')?.snapshotNativePhysicsImpact?.(payload);
      if (impact && this._thrownByPlayer(body) && activeThrownCarry(state, body)
        && !(state.player?.tether?.active && state.player.tether.targetId === body.id)) {
        this._tellLoadBank(body, face, impact, state.tick);
      }
      return;
    }
    if (a === b || a.alive === false || b.alive === false) return;
    // CX-093: repair canisters heal on impact rather than dealing kinetic collision damage.
    if (isRepairCanisterEntity(a) || isRepairCanisterEntity(b)) return;
    const currentTick = nonNegativeTick(state.tick);
    const tick = Number.isFinite(payload.tick) ? nonNegativeTick(payload.tick) : currentTick;
    if ((a.data?.lightRow && repeatedStrike(a, b, tick)) || (b.data?.lightRow && repeatedStrike(b, a, tick))) return;
    // physics interns the identical sorted pair key on the pooled payload — reuse it instead
    // of allocating `${a}\0${b}` again per admitted contact.
    const internedKey = typeof payload.pairKey === 'string' ? payload.pairKey : null;
    const orchardPod = (a.type === 'payload' && a.data?.orchardKind === 'pod')
      || (b.type === 'payload' && b.data?.orchardKind === 'pod');
    // Native physics has already admitted this contact or hard re-hit. Orchard pods keep
    // their finite shock cooldown even on a repeated admitted receipt: the same impact
    // inside the pair cooldown must not double-count.
    if ((payload.contactAdmitted !== true || orchardPod) && !this._admitPair(a.id, b.id, tick, internedKey)) return;
    const exchangedMomentum = Math.max(0, finite(payload.impulse, payload.dp));
    if (!(exchangedMomentum > 0)) return;

    // A player-propelled hull carries the cause of the whole contact. Share the freshest causal
    // impulse across both consequence directions so the struck hull does not become an
    // environment-attributed kill merely because the impulse was recorded on the incoming hull.
    // This read also repairs held provenance. Even loose scenery needs that and
    // the bank/line-head hooks, but only a live kick propagates through it.
    const cause = this._contactProvenance(a, b, tick, tick < currentTick);
    const resolve = orchardPod || needsImpactResolution(a, state) || needsImpactResolution(b, state);
    const causalProvenance = cause || (resolve ? explicitContactProvenance(payload, tick) : null);
    if (orchardPod) {
      // Native Orchard observation is intentionally closed during contact publication.
      // Reuse this owner's end-of-step queue and revalidate lives/custody after the tail.
      const nativeOwner = this.registry?.get?.('physics')?._sg02;
      const key = `${craftContactKey(tick, a.id, b.id)}:orchard`;
      this._pendingCraftContacts.set(key, { key, a, b, exchangedMomentum, tick,
        causalProvenance, orchardOnly: true, nativeOwner, nativeWorld: nativeOwner?.world,
        payload: Object.freeze({ ...snapshotContactPayload(payload, tick),
          backend: payload.backend, aGeneration: payload.aGeneration, bGeneration: payload.bGeneration }) });
      this.bus?.queue?.(RESOLVE_PENDING_CRAFT_CONTACT_EVENT, { key });
    }
    if (resolve && this._potentialWhipContact(state, a, b)) {
      this._deferCraftContact(a, b, payload, exchangedMomentum, tick, causalProvenance);
      return;
    }

    this._tellLoadBank(a, b, payload, tick);
    this._tellLoadBank(b, a, payload, tick);
    if (resolve) this._resolveContact(a, b, payload, exchangedMomentum, tick, causalProvenance, false);
  },

  /** A thrown load rings a fixed wall. At the Forge, the wall also returns loose debris. */
  _tellLoadBank(body, surface, payload, tick) {
    const speed = finite(payload.preSolveClosingSpeed);
    if (surface.physicsBody?.dynamic !== false || speed < PLOUGH_MIN_SPEED || DAMAGEABLE_MOTION.has(body.type)) return;
    const sign = body.id === payload.bId ? 1 : -1;
    const nx = finite(payload.normal?.x) * sign;
    const nz = finite(payload.normal?.z) * sign;
    // The existing bank writer tops up only missing normal speed and emits one
    // impact cue per contact cluster. Fitted Bounce continues to spend its own hits.
    const state = this.state;
    if (surface.dressingResident && surface.data?.passageBank === 'load' && !(body.carry?.bounce > 0)) {
      const len = Math.hypot(nx, nz);
      // Leave enough speed to cross the chute. A faster fitted rebound
      // already solved by the physics owner never receives a second kick.
      if (len > 0) this._bankOffWall(body, surface, nx / len, nz / len,
        Math.min(speed * 0.55, 120), payload, tick);
    } else if (state?.world?.adventureArenaSites?.activeRicochetSite === FORGE.arenaId
      && state.world.currentSectorId === FORGE.sectorId && state.run?.kind !== 'survival'
      && !(body.carry?.bounce > 0) && body.physicsBody?.dynamic === true && FORGE_LOADS.has(body.type)
      && body.pos && distSqXZ(body.pos, FORGE.center) <= ADVENTURE_ARENA_SITE_RADIUS ** 2) {
      const len = Math.hypot(nx, nz);
      if (len > 0) this._bankOffWall(body, surface, nx / len, nz / len,
        Math.min(speed * FORGE.reboundShare, FORGE.reboundSpeedCap), payload, tick);
    } else if (body.carry) {
      this._tellWallBank(this._wallBankOf(body), body, surface, nx, nz, 0, payload, tick);
    }
  },

  hasPlayerContactCause(a, b, tick) {
    const playerId = this.state?.playerId;
    if (playerId == null) return false;
    const provenance = this._contactProvenance(a, b, tick, true);
    return provenance?.actorId === playerId && provenance.tag !== 'environment';
  },

  // Perf-instrumentation seams (F1 crowd-cost): the stress fixture sub-attributes _onImpact's
  // phases by wrapping these `this.` methods exactly the way it wraps physics internals. Pure
  // delegation — the module functions remain the single implementation.
  _contactProvenance(a, b, tick, observeOnly = false) {
    return contactImpulseProvenance(a, b, tick, observeOnly);
  },

  _potentialWhipContact(state, a, b) {
    return isPotentialMasslineWhipContact(state, a, b);
  },

  _deferCraftContact(a, b, payload, exchangedMomentum, tick, causalProvenance) {
    const key = craftContactKey(tick, a.id, b.id);
    this._pendingCraftContacts.set(key, {
      key,
      a,
      b,
      payload: snapshotContactPayload(payload, tick),
      exchangedMomentum,
      tick,
      causalProvenance,
    });
    if (this.bus && typeof this.bus.queue === 'function') {
      this.bus.queue(RESOLVE_PENDING_CRAFT_CONTACT_EVENT, { key });
    }
  },

  _onWhipImpact(payload) {
    if (!isDamageBearingWhipReceipt(payload)) return;
    const key = craftContactKey(payload.tick, payload.targetId, payload.victimId);
    const pending = this._pendingCraftContacts.get(key);
    if (!pending) return;
    this._pendingCraftContacts.delete(key);
    // The authoritative observer has now claimed this exact tick + mass + victim contact. Resolve
    // its control/presentation receipt immediately, before the downstream victim/recoil consumers,
    // while leaving baseline craft damage at zero so there are exactly two authored damage packets.
    //
    // PQ-140.01 — EXCEPT when one of the two bodies is a heavy. A mass-150+ hull is terrain
    // (`HEAVY_AS_TERRAIN_MASS`), and terrain contact is never a suppression case: a hull that meets
    // rock at speed dies whether or not a rope put it there, and a whip-thrown light meeting an
    // Atlas must mean the same thing. Suppressing here is what made the packet's own headline verb
    // — "the player can throw lights into it" — the one route where a heavy stayed soft: the whip's
    // recoil packet on the thrown hull is `momentum x 0.65 / 100` (row-482 guns-nudge retune; was
    // /250), about 6 points on a 260-point Wasp. The two authored whip packets are untouched; the
    // heavy's own side of this contact still computes zero because its Δv sits under the damage
    // threshold, so the only thing this admits is the thrown light's crumple.
    const heavyInvolved = positiveMass(pending.a) >= HEAVY_AS_TERRAIN_MASS
      || positiveMass(pending.b) >= HEAVY_AS_TERRAIN_MASS;
    // R13-1 bowling: when the whipped mass is itself a hull, the hull it struck takes the thrown
    // rock's law (impulseKernel `struckByLineHull`: the terrain crumple law on the pre-solve
    // closing speed), not the suppressed craft baseline. Before this a solid Line hit was the one
    // hull-on-hull contact that dealt nothing but combat's small whip packet, while a sub-solid
    // glance the observer never claimed still read the ordinary craft law. The club's own side is
    // untouched: suppressed (it pays only masslineImpactDamage's bounded recoil and flies on to the
    // next packmate) or, with a heavy involved, the PQ-140.01 verdict above.
    const club = String(pending.a.id) === String(payload.targetId) ? pending.a
      : String(pending.b.id) === String(payload.targetId) ? pending.b : null;
    // fh2-x-billet-one-blow: a Foundry billet's strike is the room's authored blow, which replaces this
    // contact's craft damage on both sides (survivalArena._onBilletStrike); it never stacks.
    if (club && isBilletStrike(payload, club, club === pending.a ? pending.b : pending.a)) {
      this._resolveDeferredCraftContact(pending, true, null);
      return;
    }
    const clubIsHull = !!club && DAMAGEABLE_MOTION.has(club.type);
    // The rope's authoritative hit is the cause of the whole contact even when the thrown hull has
    // no fresh impulse record left (a still-latched club is the common case). Stamp the cause on
    // the deferred contact itself; victim kill credit and room-kill pay then follow the player.
    if (clubIsHull && this.state?.playerId != null) {
      pending.causalProvenance = Object.freeze({
        actorId: this.state.playerId,
        weaponId: 'massline',
        tag: 'massline_whip',
        appliedTick: Number.isFinite(payload.tick) ? payload.tick : pending.tick,
        magnitude: Math.max(0, Number(payload.momentum) || 0),
      });
    }
    this._resolveDeferredCraftContact(pending, !heavyInvolved, clubIsHull ? club.id : null);
  },

  _onCombatDamage(payload) {
    // Lure-credit engagement memory: player-involved damage stamps the other hull, so a
    // later stream-rock kill can tell a baited attacker (engaged within the row's window)
    // from a neutral passer-by. Stamped before the overkill gate below, which only reads
    // weapon/bomb/mine origins.
    const playerId = this.state && this.state.playerId;
    if (payload && playerId != null && this._lureEngagement) {
      const now = Number(this.state.simTime) || 0;
      const stamp = (id) => {
        if (id == null || id === playerId) return;
        const body = this.state.entities && typeof this.state.entities.get === 'function'
          ? this.state.entities.get(id) : null;
        const gen = body ? (body.occupantGeneration ?? null) : null;
        if (this._lureEngagement.size > 512) {
          const oldest = this._lureEngagement.keys().next().value;
          if (oldest !== undefined) this._lureEngagement.delete(oldest);
        }
        this._lureEngagement.set(`${id}:${gen}`, now);
      };
      if (payload.attackerId === playerId) stamp(payload.targetId);
      if (payload.targetId === playerId) stamp(payload.attackerId);
    }
    // Overkill-fracture feed: damage.js clamps post-kill hull at zero, so the depth of the
    // killing blow (pre-hit hull + raw blow) is remembered here against the shared seam
    // catalog. Non-weapon/bomb/mine origins (collision, action, field) never qualify.
    // combats:damage has no tick field, so stamp the current sim tick — damage routes
    // synchronously inside entity:killed's own call stack (window: 2 ticks).
    if (!payload || payload.targetId == null) return;
    const originKind = payload.origin && payload.origin.kind;
    if (!OVERKILL_ORIGIN_KINDS.includes(originKind)) return;
    const hullBefore = Number(payload.before && payload.before.hull);
    const hullMax = Number(payload.before && payload.before.hullMax);
    const rawBlow = Number(payload.rawTotal ?? payload.amount ?? payload.applied ?? payload.hullDamage);
    if (!(hullMax > 0) || !(rawBlow > 0) || !Number.isFinite(hullBefore)) return;
    noteLethalBlow(this.state, payload.targetId, {
      targetGeneration: payload.targetGeneration,
      contact: payload.pos,
      hullAfter: payload.after?.hull,
      hullBefore,
      hullMax,
      rawBlow,
      originKind,
      tick: nonNegativeTick(this.state.tick),
    });
  },

  _resolvePendingCraftContact(payload) {
    const key = typeof payload.key === 'string' ? payload.key : '';
    const pending = this._pendingCraftContacts.get(key);
    if (!pending) return;
    this._pendingCraftContacts.delete(key);
    this._resolveDeferredCraftContact(pending, false);
  },

  _resolveStrandedCraftContactsBefore(tick) {
    for (const [key, pending] of this._pendingCraftContacts) {
      if (pending.tick >= tick) continue;
      this._pendingCraftContacts.delete(key);
      this._resolveDeferredCraftContact(pending, false);
    }
  },

  _resolveOrchardContactsAtTick(tick) {
    if (tick !== this.state?.tick) return;
    for (const [key, pending] of this._pendingCraftContacts) {
      if (!pending.orchardOnly || pending.tick !== tick) continue;
      this._pendingCraftContacts.delete(key);
      this._resolveDeferredCraftContact(pending, false);
    }
  },

  // `lineHullId` (R13-1): the hull whipped on the player's Line, when a damage-bearing whip receipt
  // claimed this contact. The body on the other side reads the thrown rock's law.
  _resolveDeferredCraftContact(pending, suppressCraftDamage, lineHullId = null) {
    if (pending.orchardOnly) {
      this._resolveOrchardPodShock(pending.a, pending.b, pending);
      this._resolveOrchardPodShock(pending.b, pending.a, pending);
      return;
    }
    this._resolveContact(
      pending.a,
      pending.b,
      pending.payload,
      pending.exchangedMomentum,
      pending.tick,
      pending.causalProvenance,
      suppressCraftDamage,
      lineHullId,
    );
  },

  _resolveContact(a, b, payload, exchangedMomentum, tick, causalProvenance, suppressCraftDamage, lineHullId = null) {
    if (haulNoHurt(this.state, a, b) || friendHoldNoHurt(this.state, a, b)) return;
    // Who is loose is read ONCE, before either side resolves: resolving one side tumbles it, and
    // reading the flag afterwards would let the striker take its own projectile knock whenever it
    // happened to be resolved second (id order), which is neither symmetric nor intended.
    const looseA = isLooseHull(this.state, a);
    const looseB = isLooseHull(this.state, b);
    // Kick stamps are read ONCE too (OVH-01c1 review): resolving the first direction stamps
    // the body it flung, and re-reading live in the second direction would spend that brand-new
    // stamp on the same collision — corrupting Newton's Cradle momentum and letting a rock
    // (low id) hand Billiards a kill the swapped ids would not.
    const stampA = readKickStamp(a, this.state);
    const stampB = readKickStamp(b, this.state);
    const ballA = wreckingBallHit(this.state, a, b, stampA, payload);
    const ballB = wreckingBallHit(this.state, b, a, stampB, payload);
    // Snapshot admitted live body lives before resolving either direction: the first direction
    // may destroy the wreck even though it was a valid participant at contact admission.
    const chainA = this._chainContactForBody(a, tick);
    const chainB = this._chainContactForBody(b, tick);
    // R13-1: the side the Line's hull struck is never suppressed; it reads the thrown rock's law.
    const aStruck = lineHullId != null && String(b.id) === String(lineHullId);
    const bStruck = lineHullId != null && String(a.id) === String(lineHullId);
    // Read both roots before either direction can stamp one. The incoming body
    // alone may pass the flight on, even when its id sorts after the victim.
    const transfers = payload.preSolveClosingSpeed >= PROJECTILE_HULL_LAW.minClosingSpeed;
    const rootA = transfers && payload.causalActorId !== b.id
      ? readPlayerAssistChain(a, this.state, OBSERVE_ONLY) : null;
    const rootB = transfers && payload.causalActorId !== a.id
      ? readPlayerAssistChain(b, this.state, OBSERVE_ONLY) : null;
    this._resolveTarget(a, b, payload, exchangedMomentum, tick, causalProvenance,
      aStruck ? false : suppressCraftDamage, looseB, chainB, stampA, stampB, aStruck, rootB, ballA);
    this._resolveTarget(b, a, payload, exchangedMomentum, tick, causalProvenance,
      bStruck ? false : suppressCraftDamage, looseA, chainA, stampB, stampA, bStruck, rootA, ballB);
  },

  _resolveOrchardPodShock(target, other, pending) {
    const state = this.state;
    const { payload, exchangedMomentum, tick, causalProvenance } = pending;
    if (target.type === 'payload' && target.alive !== false) {
      // Orchard shock shares the existing collision law and combat writer, but never
      // enters craft hitstun/fracture/tear-off paths. Labels are only a cheap prefilter;
      // current native-ready custody is the authority for this exact released life.
      if (state.mode !== 'flight'
        || entityById(state,target.id) !== target || entityById(state,other.id) !== other
        || target.data?.orchardKind !== 'pod' || payload.backend !== 'rapier-dynamic'
        || payload.tick !== state.tick
        || !Number.isSafeInteger(payload.aGeneration) || !Number.isSafeInteger(payload.bGeneration)
        || payload.aGeneration !== entityById(state, payload.aId)?.occupantGeneration
        || payload.bGeneration !== entityById(state, payload.bId)?.occupantGeneration) return;
      const physics = this.registry?.get?.('physics');
      if (!pending.nativeOwner || physics?._sg02 !== pending.nativeOwner
        || physics._sg02.world !== pending.nativeWorld || !physics.readOrchardPodReady?.(target)) return;
      const receipt = resolveCollisionConsequence({ target, other, exchangedMomentum, tick,
        provenance: causalProvenance, pos: payload.pos, normal: payload.normal,
        preSolveClosingSpeed: payload.preSolveClosingSpeed, payloadDamageOnly: true });
      if (receipt?.impactDamage > 0) this._routeImpactDamage(target, other, receipt);
      return;
    }
  },

  _chainContactForBody(body, tick) {
    if (!this.state || body?.type !== 'wreck') return null;
    const witness = currentChainWreckWitness(this.state, body);
    if (!witness) return null;
    const observeOnly = tick < nonNegativeTick(this.state.tick);
    const history = readRecentImpulseProvenanceHistory(body, tick, undefined, observeOnly);
    const provenance = readRecentImpulseProvenance(body, tick, undefined, observeOnly);
    return { witness, provenance, history, body, playerId: this.state.playerId };
  },

  _resolveTarget(target, other, payload, exchangedMomentum, tick, causalProvenance, suppressCraftDamage, strikerLoose = false, chainContact = null, targetStamp = null, strikerStamp = null, struckByLineHull = false, incomingRoot = null, wreckingBall = false) {
    const state = this.state;
    // fh2-u-plate-orbit fix (D6): a just-thrown orbit plate inside its owner-pass window
    // (TELEKINESIS_ORBIT_OWNER_PASS_S, stamped by telekinesis at release) never hurts its
    // own pilot — the throw leaves from past the hull, and this is the belt to that brace.
    if (target && target.id === state.playerId && other && other.data
      && Number(other.data.orbitThrownUntil) >= Number(state.simTime || 0)) return;
    if (target && target.id === state.playerId && other && plateTakesIt(state, other)) return;
    const bladed = other && other.id === state.playerId ? this._strikeWithBlade(target, other, payload, tick) : null;
    if (other?.id === state.playerId && !bladed) {
      this._sendByRam(target, other, payload, tick);
      this._glance(target, other, payload, tick);
    }
    // What he kicks into or the blade hits is the pilot's, whoever's shot was the last thing to nudge his ship.
    if (causalProvenance?.actorId !== state.playerId && (bladed || (other?.id === state.playerId
      && payload.causalActorId === other.id && (other.flags?.boosting || pilotLaunching(state, other))))) {
      causalProvenance = explicitContactProvenance({ causalActorId: state.playerId }, tick);
    }
    // OVH-01c1 — the pilot body-effects seam. Every read inside is a pilotHas/kick-stamp
    // query, so with no pilot record this returns { dealtMult: 1, kill: null } without
    // touching the contact (off = byte-identical). Runs before the wreck branch: a kicked
    // wreck is a loose body too. Detection only — kills flush after the slam note arms.
    const pilot = this._pilotContactEffects(target, other, payload, tick, targetStamp, strikerStamp);
    const pilotDealtMult = pilot.dealtMult;
    // A ship the blade throws is worth more alive, so Snowplow's own kill waits for the next hit.
    if (bladed && !bladed.stopped && !bladed.starter) pilot.kill = null;
    if (target.type === 'wreck') {
      // Wrecks share the contact damage law and combat's hull/death writer, but never
      // enter ship helm-loss or fracture paths. The pair cooldown already admitted this hit.
      // Uncaused ambient brushes leave wrecks intact as cover and throwable ammo.
      const wreckUncaused = isUncausedContact(state, target, other, causalProvenance, null, pilotDealtMult, payload);
      if (!wreckUncaused) {
        const receipt = resolveCollisionConsequence({
          target, other, exchangedMomentum, tick, provenance: causalProvenance,
          pos: payload.pos, normal: payload.normal,
          preSolveClosingSpeed: payload.preSolveClosingSpeed, wreckDamageOnly: true,
        });
        const shardDamage = shatterContactDamageOf(other);
        // A shard's stamp scales a real consequence: under the kernel's momentum limit there is
        // no receipt to route through, so that graze deals nothing, as for any other body.
        const damage = receipt
          ? (shardDamage != null ? shardDamage : scaledImpactForHotDebris(receipt, other, state)) : 0;
        if (damage > 0) this._routeImpactDamage(target, other, receipt, damage);
      }
      // OVH-01c1 — a wreck carries no fracture slam, so its pilot kill flushes here.
      if (pilot.kill) this._routePilotCollisionKill(target, pilot.kill.attackerId, pilot.kill.sourceKind, tick, pilot.kill.structuralCap);
      return;
    }
    if (isStationPartTankBody(target)) {
      // The anchored tank takes the same collision law as any other target (payloadDamageOnly
      // admits the kernel read; the routing below is the ordinary impact-damage writer, so a
      // player ram lands with the player as attacker and the existing law judges it, while an
      // ambient rock nobody threw carries no player crime). No hitstun/fracture: it is bolted
      // to the station, exactly like the wreck branch above holds for wrecks.
      const tankUncaused = isUncausedContact(state, target, other, causalProvenance, null, pilotDealtMult, payload);
      const receipt = resolveCollisionConsequence({
        target, other, exchangedMomentum, tick, provenance: causalProvenance,
        pos: payload.pos, normal: payload.normal,
        preSolveClosingSpeed: payload.preSolveClosingSpeed, payloadDamageOnly: true,
        suppressCraftDamage, uncaused: tankUncaused, uncausedIsFree: isSwarmRun(state),
      });
      if (receipt && receipt.impactDamage > 0) this._routeImpactDamage(target, other, receipt);
      return;
    }
    if (target.id === state.playerId) {
      // Swarm banks in survivalArena. Open-space rock and wall contacts bank here.
      if (!DAMAGEABLE_MOTION.has(target.type) || isSwarmRun(state)) return;
      const surface = collisionSurface(other);
      if (surface !== 'terrain' && surface !== 'structure') return;
      const speed = finite(payload.preSolveClosingSpeed);
      const capSpeed = resolveGovernedCombatSpeed(target, state, 0)
        || (Number.isFinite(target.maxSpeed) && target.maxSpeed > 0 ? target.maxSpeed : 0);
      const hit = resolveCollisionLaw({ victimClass: 'pilot-adventure', closingSpeed: speed, capSpeed });
      if (!(hit.bounceSpeed > 0)) return;
      // Away from the surface: physics:impact normals run aId->bId, so the pilot's
      // away bearing is +normal as body b and -normal as body a (the signed-throw
      // read below uses the same sign). Positions are the honest fallback.
      const sign = target.id === payload.bId ? 1 : target.id === payload.aId ? -1 : 0;
      let awayX = finite(payload.normal && payload.normal.x) * sign;
      let awayZ = finite(payload.normal && payload.normal.z) * sign;
      if (!(awayX !== 0 || awayZ !== 0)) {
        awayX = finite(target.pos && target.pos.x) - finite(other && other.pos && other.pos.x);
        awayZ = finite(target.pos && target.pos.z) - finite(other && other.pos && other.pos.z);
      }
      const awayLen = Math.hypot(awayX, awayZ);
      if (!(awayLen > 0) || !Number.isFinite(awayLen)) return;
      awayX /= awayLen; awayZ /= awayLen;
      this._bankOffWall(target, other, awayX, awayZ, hit.bounceSpeed, payload, tick);
      return;
    }
    if (!DAMAGEABLE_MOTION.has(target.type)) return;
    const player = entityById(state, state.playerId);
    const targetHostile = isHostileForAI(state, target, player);
    const life = bodyLife(target, state);
    const targetHullMax = life?.hull ?? Math.max(0, Number(target.hullMax) || 0);
    const targetHullBefore = Math.max(0, Number(target.hull) || 0);
    // A ram/flail identity check must read the CONTACT's own causal attribution: while towing
    // the rope's freshest provenance would otherwise shadow the direct-contact fact and silently
    // disarm the strike verb. Rope-family records ride a body the tether is already working —
    // they are not this contact's fresh cause. Nor is the pilot's own shot or shove: he set the
    // ship up and then drove into it, and that is the ram. Anybody else's recorded impulse (a gun
    // hit, a blast, a well pull) IS the real cause and outranks the plate.
    const explicitContact = explicitContactProvenance(payload, tick);
    const ramProvenance = explicitContact
      && explicitContact.actorId === state.playerId
      && (causalProvenanceShadowsOnlyRope(causalProvenance) || causalProvenance.actorId === state.playerId)
        ? explicitContact : causalProvenance;
    const ramPlate = playerRamPlateImpact(other, state.playerId, tick, ramProvenance, state);
    _evidenceArg.tick = tick;
    _evidenceArg.targetId = target.id;
    _evidenceArg.otherId = other.id;
    _evidenceArg.surface = ['asteroid', 'planet'].includes(other.type)
      ? 'terrain' : other.type === 'station' ? 'structure' : 'craft';
    _evidenceArg.otherMass = positiveMass(other);
    // Probe only: five scalars are read synchronously below and the record is dropped — the
    // live-journal query skips a per-direction structuredClone the emit payload still pays.
    const observed = evidenceForConsequenceLive(_evidenceArg, state);
    let provenance = ramPlate?.provenance || causalProvenance;
    if (!ramPlate?.provenance && observed) {
      // Sync-read by resolveCollisionConsequence's normalizeProvenance copy — a scratch is
      // never the retained record.
      _provenanceScratch.actorId = observed.root.actorId;
      _provenanceScratch.weaponId = observed.root.weaponId;
      // The journal can see a Shove cancel an incoming hull's velocity before
      // its front carries that hull into the next ship. Both blows are Shove.
      const kind = observed.root.kind;
      _provenanceScratch.tag = kind === 'constraint' || kind === 'bridle' ? 'massline'
        : kind === 'field_repulsor' ? kind : 'weapon_hit';
      _provenanceScratch.tick = observed.root.tick;
      // normalizeProvenance reads appliedTick, not tick. A missing applied tick becomes 0, so a
      // cause the journal still holds looks older than the impulse window on the law card.
      _provenanceScratch.appliedTick = Number.isFinite(observed.root.tick) ? observed.root.tick : tick;
      const heldUntil = causalProvenance && Number.isFinite(causalProvenance.holdUntilTick)
        ? causalProvenance.holdUntilTick : null;
      // The scratch is reused. A dead or absent hold must not leak onto the next contact.
      _provenanceScratch.holdUntilTick = heldUntil != null && tick <= heldUntil ? heldUntil : null;
      _provenanceScratch.rootId = observed.root.id;
      provenance = _provenanceScratch;
    }
    // Hull-burst overhaul slice A (`combat.tumbleFling`): a hull that has lost its helm is a projectile,
    // so what it strikes is knocked by the closing speed and both masses, not by one solver tick.
    _consequenceArgs.target = target;
    _consequenceArgs.other = other;
    _consequenceArgs.exchangedMomentum = exchangedMomentum;
    _consequenceArgs.tick = tick;
    if (isLagrangeSlingshot(other, Number(state.simTime) || 0)) {
      provenance = { ...provenance, tag: 'slingshot', appliedTick: tick };
    } else if (incomingRoot && other.id !== state.playerId
      && (payload.contactAdmitted !== true || payload.causalActorId === other.id)
      && (!provenance || provenance.tag === 'direct_contact' || provenance.tag === 'environment'
        || provenance.tag === 'ram_plate' || provenance.tag === 'tow_flail')) {
      // A ram is direct only at the pilot's own hull. Its next contact belongs
      // to the launched body, including the blow that ends the chain.
      provenance = { actorId: incomingRoot.rootActorId, weaponId: null,
        tag: incomingRoot.rootVerb === 'tether_throw' ? 'massline_throw' : 'chain_impact',
        appliedTick: incomingRoot.startedTick, holdUntilTick: incomingRoot.transferUntilTick };
    }
    _consequenceArgs.provenance = provenance;
    _consequenceArgs.craftDamageMultiplier = pilotDealtMult !== 1
      ? (ramPlate ? ramPlate.damageMultiplier : 1) * pilotDealtMult
      : ramPlate?.damageMultiplier;
    _consequenceArgs.suppressCraftDamage = suppressCraftDamage;
    // The scratch is reused: written on every call so one Line contact never leaks into the next.
    _consequenceArgs.struckByLineHull = struckByLineHull === true;
    _consequenceArgs.pos = payload.pos;
    _consequenceArgs.normal = payload.normal;
    _consequenceArgs.preSolveClosingSpeed = payload.preSolveClosingSpeed;
    // R11 / D19: no cause on either body and no active player strike → a bump, not a kill.
    _consequenceArgs.uncaused = isUncausedContact(state, target, other, provenance, ramPlate, pilotDealtMult, payload);
    // Swarm: an uncaused bump is free (0 hull). Adventure keeps the kernel's 15 percent clamp.
    _consequenceArgs.uncausedIsFree = isSwarmRun(state);
    if (strikerLoose) {
      _strikeArgs.strikerMass = positiveMass(other);
      _strikeArgs.closingSpeed = payload.preSolveClosingSpeed;
      _consequenceArgs.projectileStrike = _strikeArgs;
    } else {
      _consequenceArgs.projectileStrike = null;
    }
    _consequenceArgs.fullWeight = other.id === state.playerId && !_consequenceArgs.uncaused;
    const receipt = resolveCollisionConsequence(_consequenceArgs);
    if (!receipt) return;
    let hitProvenance = receipt.provenance;

    // SFQ-B183 — the signed throw read. physics:impact normals are published oriented aId→bId on
    // both physics backends (contactNormalInto on custom; the capture-time re-orientation on
    // rapier-dynamic), so the way this contact THREW the victim is +normal when the victim is
    // body b and −normal when it is body a. That sign is real receipt information, not a guess.
    // It stays OFF the presentation receipt when the axis is genuinely unsigned (zero-length
    // normal) or the pair roles are unknown — the hole is honest, and presentation keeps its
    // mirrored two-sided read instead of a fabricated direction (standard rule E2).
    const throwSign = target.id === payload.bId ? 1 : target.id === payload.aId ? -1 : 0;
    const throwNormalX = finite(receipt.normal && receipt.normal.x);
    const throwNormalZ = finite(receipt.normal && receipt.normal.z);
    const signedThrow = throwSign !== 0 && (throwNormalX !== 0 || throwNormalZ !== 0)
      ? Object.freeze({ x: throwNormalX * throwSign, z: throwNormalZ * throwSign })
      : null;

    // WALL-BANK — a thrown or knocked hostile banks off a wall/rock by the same rule
    // as the pilot (above 150 closing, 60% of it, capped at governed combat speed), so
    // a hard throw caroms instead of dying flat on the surface. Only bodies the pilot
    // actually threw or set flying bank (throw window, live assist chain, or the
    // energised mark a thrown body carries): a hostile merely struck by gunfire that
    // drifts into scenery keeps the solver's answer.
    // incomingRoot is deliberately not a gate here: it is the OTHER body's assist
    // root, and a terrain/structure surface never carries one.
    if (!receipt.uncaused && (receipt.surface === 'terrain' || receipt.surface === 'structure')
      && (this._thrownByPlayer(target)
        || readPlayerAssistChain(target, state, OBSERVE_ONLY) != null
        || (target.data && target.data.energisedBy === state.playerId
          && Number(target.data.energisedUntil) > (Number(state.simTime) || 0)))) {
      const bankCap = resolveGovernedCombatSpeed(target, state, 0)
        || (Number.isFinite(target.maxSpeed) && target.maxSpeed > 0 ? target.maxSpeed : 0);
      const bankHit = resolveCollisionLaw({
        victimClass: 'hostile', closingSpeed: payload.preSolveClosingSpeed,
        mass: positiveMass(target), capSpeed: bankCap,
      });
      if (bankHit.bounceSpeed > 0) {
        let bankX = signedThrow ? signedThrow.x : 0;
        let bankZ = signedThrow ? signedThrow.z : 0;
        if (!(bankX !== 0 || bankZ !== 0)) {
          bankX = finite(target.pos && target.pos.x) - finite(other && other.pos && other.pos.x);
          bankZ = finite(target.pos && target.pos.z) - finite(other && other.pos && other.pos.z);
        }
        const bankLen = Math.hypot(bankX, bankZ);
        if (bankLen > 0 && Number.isFinite(bankLen)) {
          this._bankOffWall(target, other, bankX / bankLen, bankZ / bankLen,
            bankHit.bounceSpeed, payload, tick);
        }
      }
    }

    // A large force in a packed manifold can coexist with a stationary hull. Only
    // an outward, solved launch can carry credit beyond this particular contact.
    if (!receipt.uncaused && signedThrow && payload.preSolveClosingSpeed >= PROJECTILE_HULL_LAW.minClosingSpeed
      && (payload.contactAdmitted !== true || payload.causalActorId === other.id)) {
      const mass = positiveMass(target);
      const exchange = exchangedMomentum / mass;
      const solvedDv = payload.contactAdmitted === true
        ? Math.min(exchange, finite(target.vel?.x) * signedThrow.x + finite(target.vel?.z) * signedThrow.z)
        : exchange;
      if (solvedDv >= COLLISION_CONSEQUENCE_LIMITS.damageDeltaV) {
        const deliberateRam = other.id === state.playerId
          && !isPassivePlayerBump(state, target, other, provenance, ramPlate, payload);
        const carried = deliberateRam
          ? stampAssistChain(target, { rootActorId: state.playerId, rootVerb: 'boost_ram',
            startedAt: Number(state.simTime) || 0, startedTick: tick, hops: 0 })
          : transferCollisionAssist(incomingRoot, target, positiveMass(other), mass,
            payload.preSolveClosingSpeed, solvedDv, strikerLoose, tick);
        if (carried && (deliberateRam || carried.hops === incomingRoot.hops + 1)) {
          energiseByContact(state, target, other, deliberateRam, carried);
          if (!deliberateRam) {
            // Only a solved handoff can turn the burning victim into the
            // next striker. Ordinary burn spread stays on its own cadence.
            const burn = state.combat?.entities?.[other.id]?.statuses?.status_burning;
            if (burn && burn.expiresTick > tick + 1 && target.id !== carried.rootActorId) {
              const kernel = combatKernel(this);
              if (kernel?.statuses && kernel.catalog) relayBurn(state, kernel.statuses.schedule,
                target, ensureCombatant(state, target, kernel.catalog), burn);
            }
            // The contact tick is local to the hitstun controller. The original
            // deadline and diminishing energy ride the same private record.
            const attributed = hitProvenance.actorId === carried.rootActorId
              && hitProvenance.tag !== 'environment' && hitProvenance.tag !== 'direct_contact';
            hitProvenance = recordImpulseProvenance(target, {
              actorId: carried.rootActorId,
              weaponId: attributed ? hitProvenance.weaponId : null,
              tag: attributed ? hitProvenance.tag : 'chain_impact',
              appliedTick: tick, magnitude: Math.sqrt(2 * mass * carried.transferEnergy),
              assistChain: carried,
            });
          }
        } else if (!incomingRoot && !isSwarmRun(state) && Number(other.data?.energisedUntil) > state.simTime) {
          energiseByContact(state, target, other);
        }
      }
    }

    // R11: an uncaused bump cannot tumble — never publish collision hitstun into tumbleStates,
    // otherwise the next gentle brush sees isLooseHull=true and insta-kills both hulls.
    if (!receipt.uncaused) {
      const pushDirX = signedThrow ? signedThrow.x : throwNormalX;
      const pushDirZ = signedThrow ? signedThrow.z : throwNormalZ;
      _impulseDirScratch.x = pushDirX;
      _impulseDirScratch.z = pushDirZ;
      _impulseArg.source = 'collision';
      _impulseArg.victimId = target.id;
      _impulseArg.attackerId = other.id;
      _impulseArg.attackerMass = hitstunAttackerMassForCollision(other);
      _impulseArg.victimMass = positiveMass(target);
      const carry = activeThrownCarry(state, other);
      const extraKnock = carry ? 0.5 * carry.knock : 0;
      _impulseArg.deltaV = receipt.deltaV * (1 + extraKnock);
      if (extraKnock > 0) {
        const momentum = receipt.exchangedMomentum * extraKnock;
        queuePhysicsImpulse(target, { x: pushDirX * momentum, z: pushDirZ * momentum });
      }
      _impulseArg.dirX = pushDirX;
      _impulseArg.dirZ = pushDirZ;
      _hitSidePos.pos = receipt.pos;
      _impulseArg.hitSide = signedHitSide(target, _impulseDirScratch, _hitSidePos, target.id);
      _impulseArg.leverArm = measureHitLeverArm(target, _impulseDirScratch, _hitSidePos);
      _impulseArg.worldBody = isWorldHitstunBody(other);
      _impulseArg.provenance = hitProvenance;
      _impulseArg.tick = tick;
      publishHitstunImpulse(this.bus, _impulseArg);
    }
    const helmLossSeconds = helmLossFromTumbleStatus(readTumbleStatus(state, target), tick);
    const closingSpeed = closingSpeedFromImpact(payload);
    if (isSlamFractureCandidate(target, closingSpeed)) {
      _slamArg.closingSpeed = closingSpeed;
      _slamArg.tick = tick;
      _slamArg.contact = payload.pos;
      _slamArg.striker = other.pos;
      // The pieces follow a blow of the pilot's bow, or of what it sent on. What a haul or a thrown body
      // breaks scatters as before: flying on ahead, it would lie in that body's path and spoil the aim.
      _slamArg.blow = bladed && !bladed.stopped ? { x: bladed.vx / bladed.speed, z: bladed.vz / bladed.speed }
        : this._sentByRam(other, receipt) ? signedThrow : null;
      _slamArg.thrown = this._thrownByPlayer(target) || this._thrownByPlayer(other)
        || (!!pilot.haul && !pilot.haul.held);
      notePendingSlam(state, target, _slamArg);
    }
    // fh2 tk-shatter: a cryo-locked hull whose impact passes hull minus the margin bursts
    // into shards instead of splitting along a seam. Reserve before damage so a nested
    // death cannot steal part of the ring. Only an admitted ring earns lethal damage.
    // Admission reads the Line-protected damage, not the raw impact: a hull held on the
    // player's Line that the cap spares never plans a breakup it cannot die by.
    // FIGHT-13 — hot capital debris gate: a fresh capital fragment deals the kernel's
    // debris damage decaying over its authored window; a settled/expired fragment is
    // salvage and deals none. Ordinary bodies read scale 1 (no behavior change). Read
    // once: it depends only on the frozen receipt, this step's simTime and the striker's
    // hot-debris stamp/vel, none of which the pilot-kill flush below rewrites (that routes
    // damage at the target and queues impulses; hot stamps are written at spawn).
    // The solid whip receipt already claimed this impact. Hull against hull
    // uses this single damage route, so apply Crane here before shatter tests.
    const crane = receipt.lineHullStrike && payload.causalActorId === other.id
      && target.id !== state.playerId && !isPilotBossBody(target) && !isWorldHitstunBody(target)
      && swingsWithCrane(state, other)
      && target.team !== entityById(state, state.playerId)?.team;
    const scaledImpact = scaledImpactForHotDebris(receipt, other, state) * (crane ? 2 : 1);
    let shatterPlan = null, ring = null, displacedSlam = null;
    // SIM-SHATTER-LEAVES-A-HULL: a frozen ship the pilot's haul breaks by its strength
    // rule (pilot.haul, from _haulBreak in a Swarm run) dies by the ordinary haul break
    // and leaves its ordinary wreck, which sticks to the haul. No shard ring is planned
    // or reserved; the ice burst still presents (combat:shattered count 0 below) and the
    // kill still reads shattered, so no warm explosion stacks over it.
    let haulFrozenBreak = false;
    // Only an actual freeze needs a second, pre-kill damage calculation.
    // The pilot kill can change ownership, so the routed hit still reads live law below.
    if (scaledImpact > 0 && typeof this.helpers?.spawnEntityBatch === 'function'
      && hasActiveCryoLock(state, target, tick) && mawCollisionDamageAllowed(state, target, other, receipt)) {
      const protectedDamage = lineProtectedImpactDamage(state, target, other, receipt, scaledImpact, wreckingBall);
      const plan = protectedDamage > 0 && shatterFrozen(target, protectedDamage, ownBodyOf(state, target));
      if (plan && pilot.haul) {
        haulFrozenBreak = true;
      } else if (plan) {
        shatterPlan = plan;
        ring = reserveFracture(state, shatterPlan.count, { removals: 1 });
        if (ring) displacedSlam = consumePendingSlamIfFresh(state, target.id, tick);
        else shatterPlan = null;
      }
    }
    // The kill receipt is emitted by the damage routing below, before the shards spawn, so the
    // shatter marker rides the packet instead of the renderer pairing two events. It names the
    // ring only when the shared cap admits it now; a refused ring leaves an ordinary death.
    const shatterWillSpawn = !!ring;
    // The kill receipt reads shattered for a shard ring and for a haul-broken frozen
    // hull alike: presentation plays the ice burst only, never the warm explosion.
    const shatterPresentation = shatterWillSpawn || haulFrozenBreak;
    // OVH-01c1 — a pilot kill lands in the ordinary kill slot: after the pending-slam note
    // arms the existing hull-burst fling, before the contact's own damage is routed.
    // A haul break is this contact's own kill, so it carries the contact's facts and counts as its
    // damage: the pay, the tricks and the words all read a rope kill off them.
    let haulKill = null, pilotKillResult = null;
    // Resolve the ordinary ram first, or a kick can turn a free bump into
    // a kill and every fragment inherits a launch meant for one body.
    const drive = signedThrow && other.id === state.playerId && payload.causalActorId === state.playerId
      && closingSpeed > COLLISION_CONSEQUENCE_LIMITS.damageDeltaV && pilotHas(state, 'evolution_pile_driver')
      && (target.type === 'ship' || target.type === 'drone') && telekinesisEligible(target, state.playerId)
      && isHostileForAI(state, target, other) ? { dir: signedThrow, life: target.occupantGeneration } : null;
    if (drive) driving.set(target, drive);
    // From here to the shard ring below, whatever is born is something this break left behind.
    this._breakingHaul = pilot.haul ? other : null;
    if (pilot.kill) {
      pilotKillResult = this._routePilotCollisionKill(
        target, pilot.kill.attackerId, pilot.kill.sourceKind, tick, pilot.kill.structuralCap, shatterPresentation,
        pilot.haul ? this._contactSourceFacts(target, other, receipt, chainContact) : null,
        pilot.haul ? this._ballTag(target, other, tick, pilot.haul) : null);
      if (pilot.haul && pilotKillResult?.ok === true) haulKill = pilotKillResult;
      this._maybeLastStandRepair(
        entityById(state, state.playerId),
        { provenance: { actorId: pilot.kill.attackerId } },
        pilotKillResult);
    }
    let damage = shatterContactDamageOf(other) ?? scaledImpact;
    if (damage > 0 && !mawCollisionDamageAllowed(state, target, other, receipt)) damage = 0;
    const ordinaryDamage = damage;
    // A shattered hull dies by the shatter even when the impact alone would have left it a
    // few hull points: lift the routed packet to cover hull plus shield so the one authored
    // blow — not a second contact — is the kill.
    if (shatterPlan && damage > 0) {
      damage = Math.max(damage, targetHullBefore + Math.max(0, finite(target.shield)));
    }
    // The blade makes ammunition, not wreckage: the ship it throws keeps a sliver of hull, and dies
    // on whatever it lands in.
    // A plow fast enough for its weight breaks it there and then.
    if (bladed?.bursts) damage = Math.max(damage, targetHullBefore + Math.max(0, finite(target.shield)) + 1);
    else if (bladed && !bladed.stopped && !bladed.starter) {
      damage = Math.min(damage, Math.max(0, targetHullBefore + Math.max(0, finite(target.shield)) - BLADE_SPARES * targetHullMax));
    }
    if (bladed?.bursts) bursting.set(target, { life: target.occupantGeneration,
      x: bladed.vx - finite(target.vel?.x), z: bladed.vz - finite(target.vel?.z) });
    const ownDamage = damage > 0
      ? this._routeImpactDamage(target, other, receipt, damage, chainContact, shatterPresentation, pilot.haul, wreckingBall)
      : null;
    if (drive) {
      driving.delete(target);
      const body = drive.piece || (target.occupantGeneration === drive.life && target);
      if (body) pileDriverThrow(state, body, signedThrow.x, signedThrow.z, tick);
    }
    const damageResult = haulKill || ownDamage;
    if (pilotKillResult?.deferred || ownDamage?.deferred) {
      // Only the packet that actually kills may leave a slam or spend a ring.
      // Keep the pose, never the pooled contact or a reservation across ticks.
      ring?.cancel();
      const settle = this._heldImpact(target, other, receipt, {
        slam: displacedSlam || consumePendingSlamIfFresh(state, target.id, tick),
        plan: shatterPlan, haul: !!pilot.haul, haulFrozenBreak, damage,
        ordinary: shatterPlan && lineProtectedImpactDamage(state, target, other, receipt, Math.min(damage, ordinaryDamage), wreckingBall),
      });
      if (pilotKillResult?.deferred) pilotKillResult.aroundApply(settle);
      if (ownDamage?.deferred) ownDamage.aroundApply(settle);
    }
    // Resistances can still leave a shattered hull standing after the lifted packet; one
    // reinforcement through the same damage writer finishes the authored shatter death. So does a plow.
    if ((shatterPlan || bladed?.bursts) && damageResult?.ok === true && !damageResult.deferred && target.alive !== false) {
      const leftNow = Math.max(0, finite(target.hull)) + Math.max(0, finite(target.shield));
      if (leftNow > 0) {
        this._routeImpactDamage(target, other, receipt, Math.max(damage, leftNow * 2 + 1), chainContact, shatterPresentation);
      }
    }
    if (bladed?.bursts) bursting.delete(target);
    // OVH-01c1 juggernaut_last_stand — below 15 % hull, collision damage the player dealt
    // repairs their hull by the same amount, never above 30 % of max from this source. The
    // repair owner is the PLAYER, not the striking body: a rock or enemy the player threw
    // into a third body is still damage the player dealt.
    this._maybeLastStandRepair(entityById(state, state.playerId), receipt, ownDamage);
    // The shard ring spawns only once the lethal hit is confirmed: a plan whose routed
    // packets the Line cap (or resistances) held survivable leaves the hull whole.
    if (ring || haulFrozenBreak) this._finishFrozenBreak(target, shatterPlan, ring, haulFrozenBreak && haulKill);
    this._breakingHaul = null;
    if (target.alive !== false) clearPendingSlam(state, target);

    // fields spread into the trace's own raw record — the arg object is never retained.
    _traceArg.actorId = receipt.provenance.actorId;
    _traceArg.targetId = target.id;
    _traceArg.otherId = other.id;
    _traceArg.surface = receipt.surface;
    _traceArg.exchangedMomentum = receipt.exchangedMomentum;
    _traceArg.deltaV = receipt.deltaV;
    _traceArg.control = receipt.control;
    _traceArg.staggerTicks = receipt.staggerTicks;
    _traceArg.impactDamage = receipt.impactDamage;
    _traceArg.damageApplied = damageResult && damageResult.ok === true;
    _traceArg.debrisCount = receipt.debrisCount;
    _traceArg.weaponId = receipt.provenance.weaponId;
    _traceArg.provenance = receipt.provenance.tag;
    appendCombatTrace(state.combat, tick, 'collision.consequence', _traceArg);
    if (this.bus && typeof this.bus.emit === 'function') {
      // Every consumer registered today reads stuntEvidence synchronously and drops it, so
      // the emit ships the live journal record — the structuredClone's per-contact cost was
      // buying protection nobody used. The armed snapshot is the contract boundary: any
      // future presentation/deferred tail still receives the emit-time deep freeze (journal
      // nodes/paths append across ticks). Invariant: no inline listener may retain or
      // mutate payload.stuntEvidence past the synchronous dispatch.
      if (this.bus.setPayloadSnapshot) {
        this.bus.setPayloadSnapshot('combat:collisionConsequence', snapshotCollisionConsequencePayload);
      }
      this.bus.emit('combat:collisionConsequence', Object.freeze({
        ...receipt,
        targetGeneration: target.occupantGeneration ?? null,
        otherGeneration: other.occupantGeneration ?? null,
        ...(signedThrow ? { throwDir: signedThrow } : {}),
        stuntEvidence: evidenceForConsequenceLive(receipt, state),
        targetName: life?.name,
        victimLife: { lifeId: target.data?.stuntThreat?.lifeId ?? life?.id,
          threatClass: target.data?.stuntThreat?.threatClass ?? 'none', dead: target.alive === false },
        targetHostile,
        targetType: target.type,
        otherType: other.type,
        targetMass: positiveMass(target),
        otherMass: positiveMass(other),
        damageApplied: damageResult && damageResult.ok === true,
        hullDamage: Math.max(0, targetHullBefore - Math.max(0, Number(target.hull) || 0)),
        targetHullMax,
        targetKilled: (damageResult && damageResult.ok === true) && target.alive === false,
        helmLossSeconds,
      }));
      if (receipt.debrisCount > 0) {
        this.bus.emit('combat:collisionDebris', {
          schemaVersion: 1,
          tick,
          targetId: target.id,
          otherId: other.id,
          count: receipt.debrisCount,
          surface: receipt.surface,
          pos: receipt.pos,
          normal: receipt.normal,
          momentum: receipt.exchangedMomentum,
          provenance: receipt.provenance,
        });
      }
    if (!shatterPlan && !damageResult?.deferred) this._maybeTearOffPlating(target, receipt, damageResult, tick,
      this._sentByRam(other, receipt) ? signedThrow : null);
    }
  },

  _finishFrozenBreak(target, plan, ring, frozenHaul) {
    if (target.alive !== false) { ring?.cancel(); return; }
    if (ring) {
      consumeBreakup(target);
      spawnShatterShards(this, { victim: target, plan, admission: ring });
    } else if (frozenHaul) {
      // The haul leaves a wreck and a burst, never a second ring of pieces.
      this.bus?.emit?.('combat:shattered', { pos: { x: finite(target.pos?.x), z: finite(target.pos?.z) }, count: 0 });
    }
  },

  _heldImpact(target, other, receipt, { slam, plan, haul, haulFrozenBreak, damage, ordinary }) {
    const state = this.state;
    const sourceId = other.id;
    const sourceLife = other.occupantGeneration;
    const victimLife = target.occupantGeneration;
    const sameSource = () => other.occupantGeneration === sourceLife && entityById(state, sourceId) === other;
    return (packet, attackerId, apply) => {
      const previous = this._breakingHaul;
      const structural = packet.flags?.structuralHull;
      const ring = plan && reserveFracture(state, plan.count, { removals: 1 });
      if (plan && !ring) {
        delete packet.source.shattered;
        if (!structural) packet.channels.kinetic = ordinary;
      }
      if (slam && !ring) armCapturedSlam(state, target, { ...slam, tick: state.tick });
      this._breakingHaul = haul && sameSource() ? other : null;
      try {
        const result = apply();
        if (target.occupantGeneration !== victimLife) return result;
        // As on a warm hull, reinforce only a real, resisted hit. The admitted
        // packet retains its contact attribution and cannot requeue itself.
        if (ring && !structural && result?.ok && target.alive !== false && sameSource()) {
          const left = Math.max(0, finite(target.hull)) + Math.max(0, finite(target.shield));
          if (left > 0) {
            packet.channels.kinetic = lineProtectedImpactDamage(state, target, other, receipt, Math.max(damage, left * 2 + 1));
            apply();
          }
        }
        if (target.occupantGeneration !== victimLife) return result;
        if (ring || haulFrozenBreak) this._finishFrozenBreak(target, plan, ring, haulFrozenBreak);
        if (attackerId === state.playerId) {
          this._maybeLastStandRepair(entityById(state, state.playerId), structural ? { provenance: { actorId: attackerId } } : receipt, result);
        }
        if (!plan && !structural) this._maybeTearOffPlating(target, receipt, result, state.tick);
        return result;
      } finally {
        this._breakingHaul = previous;
        ring?.cancel();
        if (slam && target.occupantGeneration === victimLife) clearPendingSlam(state, target);
      }
    };
  },

  /**
   * Shed real plating shards on hard sub-lethal hits. Lethal rams already fracture via the
   * pending-slam note; this is the rung below — a ship that survives a slam visibly loses a
   * physical piece that tumbles off with inherited momentum, collides, and stays salvageable.
   * Player hulls never take this path (impact damage is NPC-only by contract), and admission
   * requires an actually-applied damage packet so cosmetic grazes shed nothing.
   */
  _maybeTearOffPlating(target, receipt, damageResult, tick, signedThrow = null) {
    if (!damageResult || damageResult.ok !== true || target.alive === false) return;
    if (!DAMAGEABLE_MOTION.has(target.type)) return;
    // A grabbed light body breaks into its row's own pieces, or it would leave salvage behind when it goes back.
    if (target.data?.lightRow) return;
    const debrisCount = Math.max(0, Number(receipt.debrisCount) || 0);
    if (debrisCount < TEAROFF_MIN_DEBRIS_COUNT) return;
    spawnCollisionTearOff(this, {
      hullPlating: true,
      victimId: target.id,
      tick,
      pos: receipt.pos,
      normal: receipt.normal,
      blow: signedThrow,
      vel: target.vel,
      angVel: target.angVel,
      mass: Math.max(0.1, finite(ownBodyOf(this.state, target)?.mass || target.mass, 1)),
      radius: target.radius,
      momentum: receipt.exchangedMomentum,
      closingSpeed: Number.isFinite(receipt.feelDeltaV) ? receipt.feelDeltaV : receipt.deltaV,
      count: debrisCount >= TEAROFF_SECOND_PIECE_COUNT ? 2 : 1,
    });
  },

  // Lure credit (fh2-u-weather-front): a kill by a stream rock credits the PLAYER only when
  // the victim was hostile to the player and had engaged them within the front row's window
  // (currently targeting the player, or player-involved combat stamped by _onCombatDamage).
  // A neutral passer-by struck by the same rock credits nobody. No new damage rule: the
  // hazard marker on the rock already makes the contact caused and full-strength.
  _rockStreamLureCredit(target, other) {
    if (!other || !other.data || other.data.rockStreamId == null) return false;
    const state = this.state;
    if (!state || target.id === state.playerId) return false;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player) return false;
    if (!isHostileToPlayer(target, player.team, state)) return false;
    const data = target.data || {};
    const combat = data.combat || {};
    const ai = data.ai || {};
    if (combat.targetId === state.playerId || combat.lockTarget === state.playerId
      || ai.retaliationTargetId === state.playerId
      || ai.forcePlayerTarget === true || ai.huntPlayer === true) return true;
    const at = this._lureEngagement
      ? this._lureEngagement.get(`${target.id}:${target.occupantGeneration ?? null}`) : undefined;
    if (at == null) return false;
    const windowS = Number(ROCK_STREAM_FRONT.lureCreditWindowS) || 20;
    return (Number(state.simTime) || 0) - at <= windowS;
  },

  /** What a collision packet says about its contact: the picture, the credit and any chain witness. */
  _contactSourceFacts(target, other, receipt, chainContact = null) {
    const lureCredit = this._rockStreamLureCredit(target, other);
    const collisionPresentation = { ...buildCollisionPresentationProvenance(target, other, receipt),
      slingshot: isLagrangeSlingshot(other, Number(this.state.simTime) || 0),
      ...(lureCredit ? { lureCredit: true } : {}) };
    let chainWitness = null;
    if (chainContact?.body === other && receipt.provenance.actorId === chainContact.playerId) {
      const matches = (candidate) => candidate && candidate.actorId === receipt.provenance.actorId
        && candidate.appliedTick === receipt.provenance.appliedTick && candidate.tag === receipt.provenance.tag;
      if (matches(chainContact.provenance) || chainContact.history.some(matches)) chainWitness = chainContact.witness;
    }
    return {
      weaponId: receipt.provenance.weaponId,
      impulseProvenance: receipt.provenance.tag,
      collisionPresentation,
      ...(chainWitness ? { chainWitness } : {}),
    };
  },

  /**
   * Whose ball this is, for the credit of the ship it kills: on the pilot's Rope, let go with F, or
   * something his burst haul threw. Null for every other body, and for a wall.
   */
  _ballTag(target, other, tick, haul = null) {
    const state = this.state;
    if (!isSwarmRun(state) || !other || other === target || target.id === state.playerId
      || (target.type !== 'ship' && target.type !== 'drone')) return null;
    const ball = haul || readHaul(state, other);
    if (ball) return ball.held ? HAUL_BALL_TAG : HAUL_THROW_TAG;
    if (other.id === state.playerId || !this._thrownByPlayer(other)) return null;
    const flung = readRecentImpulseProvenance(other, tick, undefined, true);
    return flung && flung.actorId === state.playerId && isThrownMassTag(flung.tag) ? HAUL_THROW_TAG : null;
  },

  _routeImpactDamage(target, other, receipt, damageOverride, chainContact = null, shattered = false, haul = null, wreckingBall = false) {
    const kernel = combatKernel(this);
    if (!kernel || typeof kernel.routeDamage !== 'function') return null;
    const sourceKind = `collision_${receipt.surface}`;
    // FIGHT-13: a hot-debris scale arrives here; otherwise the kernel receipt stands as is.
    let impactDamage = Number.isFinite(damageOverride) ? Math.max(0, damageOverride)
      : Math.max(0, Number(receipt.impactDamage) || 0);
    // A held body, a ploughing throw and a Wrecking Ball driving through another
    // fighter take the same reduced contact damage. Gunfire never routes through here.
    // THROW-01: the held body swings as a club at half strength; the throw is the payoff. Measured
    // before this, a held swing out-killed the same second after release (4.1 vs 2.7 per attempt).
    // A hull already released into the Line's strike is the throw's payoff, not a half-strength
    // held swing. The whip receipt marks that exact victim side; every other held club keeps scale.
    impactDamage = lineProtectedImpactDamage(this.state, target, other, receipt, impactDamage, wreckingBall);
    // routeDamage may synchronously cross the lethal threshold and invoke combat.kill. Snapshot the
    // live body/contact truth before that call so the sole death owner can publish an immutable
    // presentation receipt without querying a retired entity or inventing collision provenance.
    const facts = this._contactSourceFacts(target, other, receipt, chainContact);
    const { collisionPresentation } = facts;
    const lureCredit = collisionPresentation.lureCredit === true;
    const packet = scalarHitToDamagePacket({
      damage: impactDamage,
      damageType: 'kinetic',
      pos: receipt.pos,
      source: {
        kind: sourceKind,
        ...facts,
        // This impact kills a frozen hull by shatter: the kill receipt names it so the
        // renderer draws the ice burst only, never the warm ship-death explosion over it.
        ...(shattered ? { shattered: true } : {}),
      },
    });
    // A physical blow breaks wreckage regardless of the dead body's former team.
    packet.flags = { allowAnyTarget: true, ignoreFriendlyFire: target.type === 'wreck' };
    // A haul let go keeps its kill's beat even when the ship it broke stopped it for this step.
    const ploughing = other && other !== target
      ? isPloughing(this.state, other) || haul?.held === false : false;
    const carry = !shattered && !receipt.uncaused && activeThrownCarry(this.state, other);
    const life = target.occupantGeneration;
    // A bump the pilot did not drive into is nobody's attack: an uncaused contact whose striking
    // body is the pilot names no attacker, so the law and the heat ledger never read it as a ram.
    const pilotBlameless = receipt.uncaused === true && other
      && (other.id === this.state.playerId || isStrayRam(this.state, target, other));
    const ballTag = this._ballTag(target, other, receipt.tick, haul);
    const routed = kernel.routeDamage({
      attackerId: lureCredit ? this.state.playerId : pilotBlameless ? null : receipt.provenance.actorId,
      targetId: target.id,
      packet,
      origin: {
        kind: 'collision',
        id: receipt.surface,
        weaponId: receipt.provenance.weaponId,
        ...(ballTag ? { tag: ballTag } : null),
      },
    });
    if (carry?.flame > 0 && !routed?.deferred && routed?.ok && target.occupantGeneration === life) {
      igniteCarriedHit(this.state, kernel, target, carry.flame);
    }
    // THROW-01 plough: each kill costs the thrown body a share of its speed.
    // FEEL: the same contact can name a hero beat — a thrown body that kills a heavy is the
    // heavier cause, any other carry kill is the plough cause. ploughKill publishes the plough
    // receipt; heroBeat keeps one beat per 0.8 s, so a carry through a pack reads as rhythm.
    if (other && other !== target) {
      const thrown = this._thrownByPlayer(other);
      if (routed?.deferred && (ploughing || thrown || carry?.flame > 0)) {
        const victimMass = positiveMass(target);
        const contact = { pos: collisionPresentation.position, normal: collisionPresentation.normal };
        const otherLife = other.occupantGeneration;
        routed.onApplied(result => {
          if (target.occupantGeneration !== life) return;
          if (result?.ok && carry?.flame > 0) igniteCarriedHit(this.state, kernel, target, carry.flame);
          if ((ploughing || thrown) && target.alive === false && entityById(this.state, other.id) === other
            && other.occupantGeneration === otherLife) {
            this._finishThrowImpact(other, contact, victimMass, ploughing, thrown, target);
          }
        });
      } else if (target.alive === false) {
        this._finishThrowImpact(other, receipt, positiveMass(target), ploughing, thrown, target);
      }
    }
    return routed;
  },

  _finishThrowImpact(other, contact, victimMass, ploughing, thrownByPlayer, target) {
    if ((ploughing || thrownByPlayer) && hullClassForMass(victimMass) === 'heavy') {
      this._emitHeroSource('combat:throwKillHeavy', contact, victimMass);
    } else if (thrownByPlayer && !ploughing && isHostileShip(this.state, target)
      && (other.type === 'wreck' || isHostileShip(this.state, other))) {
      this._emitHeroSource('combat:caromKill', contact, victimMass);
    }
    if (ploughing) {
      ploughKill(this.state, other, {
        bus: this.bus,
        pos: contact.pos,
        normal: contact.normal,
        mass: victimMass,
      });
    }
  },

  /**
   * Push a body out of a wall so it ENDS at `bounceSpeed`. Native contacts arrive already
   * answered, so only the shortfall is pushed. Two wall pieces can report one hit in the
   * same tick; the second reads what the first already queued and adds nothing parallel.
   */
  _bankOffWall(body, surface, awayX, awayZ, bounceSpeed, payload, tick) {
    const bank = this._wallBankOf(body);
    if (bank.tick !== tick) { bank.tick = tick; bank.x = 0; bank.z = 0; }
    const solved = payload.backend === 'rapier-dynamic' ? body.vel : null;
    const push = wallBankDeltaV(bounceSpeed,
      { x: finite(solved?.x) + bank.x, z: finite(solved?.z) + bank.z }, awayX, awayZ);
    const mass = positiveMass(body);
    if (push > 0 && mass > 0) {
      bank.x += awayX * push;
      bank.z += awayZ * push;
      queuePhysicsImpulse(body, { x: awayX * mass * push, y: 0, z: awayZ * mass * push },
        { tick, kind: 'wall_bank', actorId: String(surface.id) });
      if (solved) holdLentSpeed(body, Math.hypot(solved.x + bank.x, solved.z + bank.z));
    }
    if (bounceSpeed > 0) this._tellWallBank(bank, body, surface, awayX, awayZ, bounceSpeed, payload, tick);
    return bank;
  },

  _wallBankOf(body) {
    const banks = this._wallBanks || (this._wallBanks = new WeakMap());
    let bank = banks.get(body);
    if (!bank) banks.set(body, bank = { tick: -1, x: 0, z: 0, toldAt: -Infinity });
    return bank;
  },

  /** One wall hit is one event, however many wall pieces report it. */
  _tellWallBank(bank, body, surface, awayX, awayZ, bounceSpeed, payload, tick) {
    if (tick - bank.toldAt < WALL_STING_COOLDOWN_TICKS) return;
    bank.toldAt = tick;
    this.bus?.emit?.('combat:wallBank', {
      entityId: body.id, surfaceId: surface.id,
      pos: { x: finite(payload.pos?.x, finite(body.pos?.x)), z: finite(payload.pos?.z, finite(body.pos?.z)) },
      normal: { x: awayX, z: awayZ },
      speed: finite(payload.preSolveClosingSpeed), bounceSpeed, mass: positiveMass(body), tick,
    });
  },

  /** True while a body is inside the player's throw window (tetherGameplay stamps the release). */
  _thrownByPlayer(body) {
    const now = Number(this.state && this.state.simTime);
    return Number(body && body.data && body.data.thrownByPlayerUntil) >= now;
  },

  /** FEEL: publish one internal hero-beat source with the contact facts heroBeat reads. */
  _emitHeroSource(event, receipt, mass) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const pos = receipt && receipt.pos;
    const normal = receipt && receipt.normal;
    this.bus.emit(event, {
      pos: { x: finite(pos && pos.x), z: finite(pos && pos.z) },
      impactNormal: { x: finite(normal && normal.x), z: finite(normal && normal.z) },
      mass: finite(mass),
    });
  },

  /**
   * OVH-01c1 — one seam for every collision-domain pilot node. Returns { dealtMult, kill }:
   * the multiplier this direction applies to craft contact damage (1 = no pilot effect) and
   * an optional deferred stamp/plough kill descriptor ({ attackerId, sourceKind }) the caller
   * flushes after the pending-slam note arms the ordinary hull-burst fling. The Bruiser
   * kick-stamp chain effects live here because a stamped body only ever speaks when it meets
   * another body — this contact — and the Juggernaut dealt-side nodes because
   * `other === player` is exactly "the player hit it". Everything gates on
   * pilotHas/readKickStamp; with no pilot record the stamp maps are empty and every branch is
   * a false read.
   */
  _pilotContactEffects(target, other, payload, tick, targetStamp = null, strikerStamp = null) {
    const state = this.state;
    const out = { dealtMult: 1, kill: null };
    const player = entityById(state, state.playerId);
    const throwSign = target.id === payload.bId ? 1 : target.id === payload.aId ? -1 : 0;
    const nx = finite(payload.normal && payload.normal.x);
    const nz = finite(payload.normal && payload.normal.z);
    const closing = closingSpeedFromImpact(payload);
    const bossTarget = isPilotBossBody(target);
    const structuralCap = bossTarget ? PILOT_BOSS_STRUCTURAL_CHUNK : 0;

    // Both directions resolve a contact. The ship we just launched can't
    // immediately repay the original thrower on the reverse visit.
    if (payload.contactAdmitted !== true || payload.causalActorId === other.id)
      this._knockOn(target, other, strikerStamp, closing, throwSign, nx, nz, tick);

    // ── Bruiser: bodies carrying a fresh player kick stamp. ────────────────
    const strikerKick = kickStampQualifies(strikerStamp) ? strikerStamp : null;
    if (strikerKick && target.alive !== false && target.id !== state.playerId
      && !isWorldHitstunBody(target)) {
      // newtons_cradle (capstone) takes precedence: the striker stops dead and the receiver
      // gets its whole momentum, stamped as the player's, up to five hops per kick.
      if (pilotHas(state, 'bruiser_newtons_cradle') && strikerKick.kickHops < 5) {
        const mass = positiveMass(other);
        const mx = finite(other.vel && other.vel.x) * mass;
        const mz = finite(other.vel && other.vel.z) * mass;
        if (Math.hypot(mx, mz) > 0) {
          queuePhysicsImpulse(other, { x: -mx, z: -mz });
          if (queuePhysicsImpulse(target, { x: mx, z: mz })) {
            this._propagateKickStamp(target, strikerKick, { x: mx, z: mz }, tick);
          }
        }
      } else if (pilotHas(state, 'bruiser_pass_it_on') && strikerKick.kickHops < 1
        && strikerKick.impulse) {
        // pass_it_on: the same kick impulse along the contact normal — one hop only.
        const mag = Math.hypot(strikerKick.impulse.x, strikerKick.impulse.z);
        if (mag > 0) {
          const dir = throwSign !== 0 && (nx !== 0 || nz !== 0)
            ? { x: nx * throwSign, z: nz * throwSign }
            : { x: strikerKick.impulse.x / mag, z: strikerKick.impulse.z / mag };
          const impulse = { x: dir.x * mag, z: dir.z * mag };
          if (queuePhysicsImpulse(target, impulse)) {
            this._propagateKickStamp(target, strikerKick, impulse, tick);
          }
        }
      }
      // billiards: a stamped body kills the first enemy it meets above the speed where
      // collisions begin to deal damage — whatever that enemy's hull — once per kick.
      // evolution_wrecking_ball — the same kill, but the stamp is never spent: a body you knocked
      // or threw keeps killing. evolution_meteor_shower — rocks fired from the Plow do the same.
      const keepsKilling = pilotHas(state, 'evolution_wrecking_ball')
        || (pilotHas(state, 'evolution_meteor_shower') && strikerKick.record && strikerKick.record.tag === 'plow_launch');
      if (keepsKilling
        && target.alive !== false
        && closing > COLLISION_CONSEQUENCE_LIMITS.damageDeltaV
        && (target.type === 'ship' || target.type === 'drone')
        && isHostileForAI(state, target, player)) {
        out.kill = { attackerId: strikerKick.by, sourceKind: 'collision_bruiser_billiards', structuralCap };
      } else if (pilotHas(state, 'bruiser_billiards')
        && target.alive !== false
        && !isKickStampSpent(other, strikerKick)
        && closing > COLLISION_CONSEQUENCE_LIMITS.damageDeltaV
        && (target.type === 'ship' || target.type === 'drone')
        && isHostileForAI(state, target, player)) {
        markKickStampSpent(other, strikerKick);
        out.kill = { attackerId: strikerKick.by, sourceKind: 'collision_bruiser_billiards', structuralCap };
      }
    }

    // wall_splat: a stamped body meeting a wall or fixed body above the damage speed dies.
    // Terrain/structure reads isWorldHitstunBody; authored non-dynamic bodies are fixed too.
    // (No sim-side wall-scorch decal exists to stamp — the ordinary kill presentation stands.)
    const targetKick = kickStampQualifies(targetStamp) ? targetStamp : null;
    if (targetKick && target.alive !== false && other.alive !== false
      && target.id !== state.playerId
      && pilotHas(state, 'bruiser_wall_splat')
      && (isWorldHitstunBody(other)
        || (other.physicsBody && other.physicsBody.dynamic === false))
      && closing > COLLISION_CONSEQUENCE_LIMITS.damageDeltaV) {
      out.kill = { attackerId: targetKick.by, sourceKind: 'collision_bruiser_wall_splat', structuralCap };
    }

    // THE HAUL — the body on the pilot's Rope, or one just let go, breaks the hostile ship it meets
    // and keeps its speed.
    const haul = this._haulBreak(target, other, payload, tick, closing, player, bossTarget);
    if (haul) {
      out.haul = haul;
      out.kill = { attackerId: state.playerId, sourceKind: 'collision_craft', structuralCap: 0 };
    }

    // ── Juggernaut dealt-side: only ever reads when `other` IS the player. ──
    if (other === player && target.alive !== false) {
      const cruise = resolveGovernedCombatSpeed(other, state, 0);
      const playerSpeed = Math.hypot(
        finite(other.vel && other.vel.x), finite(other.vel && other.vel.z));
      // juggernaut (capstone): above cruise, whatever the player hits takes double.
      if (cruise > 0 && playerSpeed > cruise && pilotHas(state, 'juggernaut_juggernaut')) {
        out.dealtMult = 2;
      }
      // snowplough: ramming an enemy no heavier than you at ≥ 50 % of cruise kills it; the
      // kill routes through the collision family so the pending-slam fracture throws the
      // pieces forward along your velocity (the existing hull-burst fling).
      if (pilotHas(state, 'juggernaut_snowplough')
        && payload.causalActorId === state.playerId
        && cruise > 0 && closing >= 0.5 * cruise
        && (target.type === 'ship' || target.type === 'drone')
        && isHostileForAI(state, target, player)
        && positiveMass(target) <= positiveMass(other)) {
        out.kill = { attackerId: state.playerId, sourceKind: 'collision_craft' };
      }
      // shoulder_check: boosting into a body applies the Thump family's kick along the
      // contact normal, on top of the collision. The kick writes a stamp of its own —
      // a body you shoulder-checked IS a body you kicked for the Bruiser chain.
      if (pilotHas(state, 'juggernaut_shoulder_check')
        && other.flags && other.flags.boosting === true
        && target.id !== state.playerId
        && throwSign !== 0 && (nx !== 0 || nz !== 0)) {
        const impulse = { x: nx * throwSign * PILOT_THUMP_KICK_MOMENTUM, z: nz * throwSign * PILOT_THUMP_KICK_MOMENTUM };
        if (queuePhysicsImpulse(target, impulse)) {
          recordImpulseProvenance(target, {
            actorId: state.playerId,
            weaponId: 'wpn_concussion_cannon_m',
            tag: 'pilot_kick',
            appliedTick: tick,
            magnitude: PILOT_THUMP_KICK_MOMENTUM,
            by: state.playerId,
            at: Number.isFinite(state.simTime) ? state.simTime : 0,
            impulse,
            kickHops: 0,
          });
        }
      }
    }
    return out;
  },

  /**
   * A ship you sent flying meets the next one and sends it flying too: Knockback 3 for a shoved ship
   * (one hop), STRIKE (Knockback + Strong Mind) for one you threw (three). The next ship leaves at a
   * set speed, whatever gun started it, so it reads the same from a pistol and a cannon.
   */
  _knockOn(target, other, stamp, closing, throwSign, nx, nz, tick) {
    const state = this.state;
    if (other.id === state.playerId || target.id === state.playerId || target.alive === false
      || (target.type !== 'ship' && target.type !== 'drone') || (nx === 0 && nz === 0) || throwSign === 0
      || !(closing > COLLISION_CONSEQUENCE_LIMITS.damageDeltaV) || !isSwarmRun(state) || isPilotBossBody(target)) return;
    const hops = stamp?.kickHops || 0;
    const depth = strikeHop(state, other, stamp);
    if (depth) return this.launchStrike(target, nx * throwSign, nz * throwSign, depth, tick);
    if (!(stamp && hops < 1 && swarmRunRank(state.run, SWARM_RANK_KNOCK_ID) >= SWARM_KNOCK_ON_RANK)) return;
    const push = KNOCK_ON_SPEED * positiveMass(target);
    const impulse = { x: nx * throwSign * push, z: nz * throwSign * push };
    if (!queuePhysicsImpulse(target, impulse)) return;
    this._propagateKickStamp(target, { by: state.playerId, at: Number(state.simTime) || 0, kickHops: hops }, impulse, tick);
  },

  // Blood hands off the surviving ship or exactly one of its own wreck pieces.
  launchStrike(target, nx, nz, depth, tick, source = null) {
    const state = this.state;
    if (!Number.isInteger(depth) || depth < 1 || depth > 3 || !(nx || nz)
      || !isSwarmRun(state) || !swarmPairLive(state.run, 'strike')) return false;
    const push = STRIKE_SPEED * positiveMass(target);
    const impulse = { x: nx * push, z: nz * push };
    if (!queuePhysicsImpulse(target, impulse)) return false;
    stampPlayerThrow(state, target);
    strikeDepth.set(target, { depth, tick, life: target.occupantGeneration, source, generation: source?.occupantGeneration });
    this._propagateKickStamp(target, { by: state.playerId, at: finite(state.simTime), kickHops: depth - 1 }, impulse, tick);
    this.bus?.emit?.('swarm:pair', { id: 'strike', x: finite(target.pos.x), z: finite(target.pos.z) });
    return true;
  },

  /**
   * Does `other`, as the haul, break `target` here? Returns the live haul when it does. The note of
   * which body did it is written now, because the kill runs the whole death inside itself.
   */
  _haulBreak(target, other, payload, tick, closing, player, bossTarget) {
    const state = this.state;
    if (bossTarget || !(closing >= HAUL.breakSpeed) || target.alive === false
      || target.id === state.playerId || (target.type !== 'ship' && target.type !== 'drone')) return null;
    const haul = readHaul(state, other);
    if (!haul || !isHaulPrey(state, target, player)) return null;
    const before = haulVelocityBefore(state, other, tick) || other.vel;
    if (!haulBreaks({
      closing, coreSpeed: Math.hypot(finite(before.x), finite(before.z)), targetMass: target.mass,
      strength: haulStrengthNow(state, haul),
    })) return null;
    noteHaulHit(state, {
      victimId: target.id, victimGen: target.occupantGeneration, coreId: other.id, coreGen: other.occupantGeneration,
      tick, x: finite(payload.pos && payload.pos.x), z: finite(payload.pos && payload.pos.z),
    });
    this._carryHaul(other, before, haul.burns ? 1 : haul.held ? HAUL.carrySpeed : haulCarry(other.physicsBody?.mass || other.mass, target.mass), tick);
    if (!haul.held) spendPloughCarry(state, other);
    return haul;
  },

  /** What this body does next is the pilot's own throw. */
  _throwAsPilot(body, speed, tag, tick) {
    const state = this.state;
    stampPlayerThrow(state, body);
    // Sent by the bow, not by the Rope or a cast: the solver lets this one pass on its whole blow (pilotBlow).
    body._ramCarry = body.carry;
    recordImpulseProvenance(body, {
      actorId: state.playerId, weaponId: null, tag, appliedTick: tick,
      magnitude: speed * positiveMass(body), by: state.playerId, at: Number(state.simTime) || 0, kickHops: 0,
    });
  },

  _hullTrick(receipt) {
    if (receipt) this.bus?.emit?.('hull:trick', { shipId: this.state.playerId, tick: this.state.tick, ...receipt });
  },

  /** The pilot's armed ram blade met a body: throw it as the pilot's own, or be stopped by it. */
  _strikeWithBlade(target, player, payload, tick) {
    const state = this.state;
    // The starter bow parts an oncoming enemy formation. Passing merchants,
    // protected bosses and a knock from behind keep the normal solver response.
    if (ordinaryBowArmed(state) && ((payload.contactAdmitted && payload.causalActorId !== player.id)
      || isPilotBossBody(target) || (DAMAGEABLE_MOTION.has(target.type)
        && !isHostileForAI(state, target, player)))) return null;
    const hit = bladeContact(state, player, target, payload.pos, payload.preSolveClosingSpeed, tick);
    if (!hit) return null;
    if (hit.bursts) hit.bursts = DAMAGEABLE_MOTION.has(target.type) && !isPilotBossBody(target);
    const mass = positiveMass(target);
    if (!hit.stopped) {
      this._throwAsPilot(target, hit.speed, 'blade_throw', tick);
    }
    this.bus?.emit?.('blade:struck', {
      shipId: player.id, targetId: target.id, stopped: hit.stopped, side: hit.side, count: hit.count, burst: hit.bursts === true,
      speed: hit.speed, mass, pos: { x: finite(payload.pos.x), y: finite(payload.pos.y, finite(target.pos?.y)), z: finite(payload.pos.z) }, tick,
      impactNormal: { x: -Math.cos(hit.heading ?? finite(player.rot)), z: -Math.sin(hit.heading ?? finite(player.rot)) },
    });
    return hit;
  },

  /** The armed bow met a loose body hard and no blade threw it or stopped on it. It took the whole blow (pilotBlow), so it is his as well. */
  _sendByRam(target, player, payload, tick) {
    const state = this.state, line = state.player?.tether;
    if (!(payload.preSolveClosingSpeed >= BLOW_CLOSING) || !bowArmedNow(state, player)
      || !isDynamicPhysicsBodyEntity(target) || isPilotBossBody(target) || positiveMass(target) < HAUL.looseMinMass
      || (line?.active && line.targetId === target.id)) return;
    if (target.type !== 'wreck' && target.type !== 'asteroid'
      && !(DAMAGEABLE_MOTION.has(target.type) && isHaulPrey(state, target, player))) return;
    this._throwAsPilot(target, Math.hypot(finite(target.vel?.x), finite(target.vel?.z)), 'boost_ram', tick);
    // Named a ram on the body itself, so a rock he knocked loose is no attack on the merchant it finds (isStrayRam).
    stampAssistChain(target, { rootActorId: state.playerId, rootVerb: 'boost_ram',
      startedAt: finite(state.simTime), startedTick: tick, hops: 0 });
  },

  /** A ship his own blow may move: no boss, and not the one on his line. Without boost, leaning on a ship that is no enemy
   *  is pushing it on purpose. */
  _canPart(ship, player) {
    const line = this.state.player?.tether;
    return ship?.alive !== false && DAMAGEABLE_MOTION.has(ship.type) && isDynamicPhysicsBodyEntity(ship) && !isPilotBossBody(ship)
      && !(line?.active && line.targetId === ship.id)
      && (player.flags?.boosting === true || isHaulPrey(this.state, ship, player));
  },

  /** He drove into a ship and it was not thrown: neither stays stuck to the other, unless it breaks on him. */
  _glance(target, player, payload, tick) {
    const sign = player.id === payload.aId ? 1 : -1, closing = finite(payload.preSolveClosingSpeed);
    const nx = finite(payload.normal?.x) * sign, nz = finite(payload.normal?.z) * sign, length = Math.hypot(nx, nz);
    if (!(length > 0) || payload.causalActorId !== player.id || (this._parting?.tick === tick && this._parting.closing >= closing)) return;
    this._parting = { target, life: target.occupantGeneration, closing, nx: nx / length, nz: nz / length, tick };
  },

  /** Before physics, when what the blow did to it is settled. */
  _part(state) {
    const player = entityById(state, state.playerId), hit = this._parting, { tick } = state;
    this._parting = null;
    if (!player || player.alive === false) return;
    if (hit && hit.target.occupantGeneration === hit.life && tick - hit.tick <= 1 && this._canPart(hit.target, player)) {
      glanceOff(player, hit.target, hit.closing, hit.nx, hit.nz, tick);
    }
    this.registry?.get?.('physics')?.eachTouching?.(player.id, ship => {
      if (ship !== hit?.target && this._canPart(ship, player)) slipOff(player, ship, tick);
    });
  },

  /** Did the pilot drive into this, or did something he rammed? A ship that ran into him was struck by nobody. */
  _sentByRam(other, receipt) {
    return other.id === this.state.playerId ? !receipt.uncaused : pilotRammed(this.state, other);
  },

  /** What breaks on the plow is thrown like what does not: every piece leaves with the speed the whole ship would have. */
  _sendPieces(p) {
    const state = this.state, victim = entityById(state, p.victimId), sent = bursting.get(victim);
    if (!sent || sent.life !== victim.occupantGeneration) return;
    const player = entityById(state, state.playerId);
    for (const id of p.pieceIds) {
      const piece = entityById(state, id);
      if (piece?.type !== 'wreck' || piece.alive === false) continue;
      const mass = positiveMass(piece);
      queuePhysicsImpulse(piece, { x: sent.x * mass, y: 0, z: sent.z * mass },
        { tick: state.tick, kind: 'blade_throw', actorId: String(state.playerId) });
      if (player) noteHaulScrap(state, player, piece);
    }
  },

  /** The haul leaves this step with `share` of the velocity it went in with: one impulse, once. */
  _carryHaul(body, before, share, tick) {
    const x = share * finite(before.x), z = share * finite(before.z);
    const from = askHaulVelocity(this.state, body, x, z);
    if (!from) return;
    const mass = body.physicsBody.mass;
    queuePhysicsImpulse(body, { x: (x - from.x) * mass, y: 0, z: (z - from.z) * mass },
      { tick, kind: 'haul_carry', actorId: String(this.state.playerId) });
  },

  /** Hand the kick on: a fresh stamp on the receiver, one hop deeper, same window. */
  _propagateKickStamp(target, stamp, impulse, tick) {
    const state = this.state;
    if (!state || !target || target.id === state.playerId) return;
    recordImpulseProvenance(target, {
      actorId: stamp.by,
      weaponId: null,
      tag: 'pilot_kick',
      appliedTick: tick,
      magnitude: impulse ? Math.hypot(impulse.x, impulse.z) : 0,
      by: stamp.by,
      at: stamp.at,
      impulse: impulse ? { x: impulse.x, z: impulse.z } : null,
      kickHops: stamp.kickHops + 1,
      kickRoot: stamp.record && stamp.record.kickRoot ? stamp.record.kickRoot : stamp.record,
    });
  },

  /**
   * The stamped ram/splat kill: "whatever its hull" means the packet carries the victim's
   * entire remaining pool through the structural route, and the stamp's `by` is the cause.
   * A boss target passes a fixed structural cap instead — the champion cannot be one-shot by
   * a rock or a wall, but the contact still pays a real chunk of its pool.
   */
  _routePilotCollisionKill(target, attackerId, sourceKind, tick, structuralCap = 0, shattered = false, facts = null, ballTag = null) {
    const kernel = combatKernel(this);
    if (!kernel || typeof kernel.routeDamage !== 'function' || !target || target.alive === false) return null;
    const left = Math.max(0, Number(target.hull) || 0)
      + Math.max(0, Number(target.shield) || 0)
      + Math.max(0, Number(target.armorHp) || 0);
    const damage = structuralCap > 0 ? Math.min(left + 1, structuralCap) : left + 1;
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: 'kinetic',
      pos: target.pos ? { x: Number(target.pos.x) || 0, z: Number(target.pos.z) || 0 } : null,
      shieldBypass: 1,
      // A kill, not a hit: none of it goes into a subsystem instead of the hull.
      subsystemShare: 0,
      source: { kind: sourceKind, impulseProvenance: 'pilot_kick', ...facts, ...(shattered ? { shattered: true } : {}) },
    });
    packet.flags = { allowAnyTarget: true, ignoreFriendlyFire: true, structuralHull: true };
    return kernel.routeDamage({
      attackerId,
      targetId: target.id,
      packet,
      origin: { kind: 'collision', id: sourceKind, ...(ballTag ? { tag: ballTag } : null) },
    });
  },

  /**
   * juggernaut_last_stand: below 15 % hull, collision hull damage the player dealt repairs
   * their hull by the applied amount, never lifting the hull above 30 % of hullMax; it works again in
   * every later low-hull moment of the run (a lifetime ledger would let the node go dead).
   */
  _maybeLastStandRepair(other, receipt, damageResult) {
    if (damageResult?.ok && receipt?.provenance?.actorId === other?.id)
      this.repairRamHull(other, damageResult.hullDamage);
  },

  // Both solvers report actual hull lost. Shields, overkill and a kill
  // bonus are never extra repair, even on a lethal plough.
  repairRamHull(other, hullDamage) {
    const state = this.state;
    if (!state || !other || other.id !== state.playerId) return;
    if (!pilotHas(state, 'juggernaut_last_stand')) return;
    const hullMax = Math.max(0, Number(other.hullMax) || 0);
    if (!(hullMax > 0)) return;
    const hullNow = Math.max(0, Number(other.hull) || 0);
    if (!(hullNow < 0.15 * hullMax)) return;
    const dealt = Math.max(0, Number(hullDamage) || 0);
    if (!(dealt > 0)) return;
    const amount = Math.min(dealt, Math.max(0, 0.30 * hullMax - hullNow));
    if (!(amount > 0)) return;
    const kernel = combatKernel(this);
    if (!kernel || typeof kernel.repairHulls !== 'function') return;
    kernel.repairHulls([{ entityId: other.id, amount }], 'juggernaut_last_stand');
  },

  _admitPair(aId, bId, tick, internedKey = null) {
    const key = internedKey || pairKey(aId, bId);
    const previous = this._pairTicks.get(key);
    if (Number.isFinite(previous) && tick - previous < COLLISION_CONSEQUENCE_PAIR_COOLDOWN_TICKS) return false;
    this._pairTicks.set(key, tick);
    if (this._pairTicks.size > 512) {
      const cutoff = tick - COLLISION_CONSEQUENCE_PAIR_COOLDOWN_TICKS;
      for (const [entryKey, entryTick] of this._pairTicks) {
        if (entryTick < cutoff) this._pairTicks.delete(entryKey);
      }
    }
    return true;
  },

  _resetTransientState() {
    this._breakingHaul = null;
    this._parting = null;
    this._lureEngagement = new Map();
    this._pairTicks = new Map();
    this._pendingCraftContacts = new Map();
    this._wallBanks = new WeakMap();
  },

};

/** Fraction of contact damage the body on the player's Line takes while it is being swung. */
export const HELD_BODY_CONTACT_DAMAGE_SCALE = 0.15;
export const HELD_BODY_MAX_SHARE_PER_HIT = 0.2;
export const HELD_BODY_OUTGOING_DAMAGE_SCALE = 0.5;
export function isHeldOnPlayerLine(state, body) {
  const tether = state && state.player && state.player.tether;
  return !!(body && tether && tether.active && tether.targetId === body.id
    && body.id !== state.playerId);
}

export function swingsWithCrane(state, body) {
  if (!isHeldOnPlayerLine(state, body) || body._haul || !DAMAGEABLE_MOTION.has(body.type)
    || !isSwarmRun(state) || !pilotHas(state, 'rigger_crane')) return false;
  const joint = state.combat?.attachments?.byId?.[state.player.tether.attachmentId];
  return joint?.state === 'active' && joint.targetId === body.id
    && joint.targetGeneration === body.occupantGeneration;
}

// The weapon takes the Line's reduced collision damage only when it drove into
// the enemy. Sample both lives before either direction can retire the victim.
function wreckingBallHit(state, body, other, stamp, impact) {
  return !!stamp && impact.causalActorId === body.id && !!body.carry
    && (body.type === 'ship' || body.type === 'drone') && (other.type === 'ship' || other.type === 'drone')
    && other.id !== state.playerId && !isPilotBossBody(other) && !isWorldHitstunBody(other)
    && closingSpeedFromImpact(impact) > COLLISION_CONSEQUENCE_LIMITS.damageDeltaV
    && kickStampQualifies(stamp) && pilotHas(state, 'evolution_wrecking_ball')
    && !!activeThrownCarry(state, body) && isHostileForAI(state, other, entityById(state, state.playerId));
}

// The one Line-protection law for contact damage, in the order the routing applies it:
// outside Swarm a body held on the player's Line strikes at half strength (a hull the Line struck
// itself is the throw's payoff and pays in full), and a held or ploughing target takes 15 percent
// of the blow, capped at a fifth of what it has left, so no single blow finishes the thing
// being held. Shatter admission reads this same protected number the routing will land.
function lineProtectedImpactDamage(state, target, other, receipt, damage, wreckingBall = false) {
  let impactDamage = Math.max(0, Number(damage) || 0);
  if (!(impactDamage > 0)) return 0;
  if (receipt?.lineHullStrike !== true && other && other !== target && isHeldOnPlayerLine(state, other)) {
    impactDamage *= isSwarmRun(state) ? 1 : HELD_BODY_OUTGOING_DAMAGE_SCALE;
  }
  if (wreckingBall || isHeldOnPlayerLine(state, target) || isPloughing(state, target)) {
    const left = Math.max(0, finite(target.hull) + finite(target.shield));
    impactDamage = Math.min(impactDamage * HELD_BODY_CONTACT_DAMAGE_SCALE, left * HELD_BODY_MAX_SHARE_PER_HIT);
  }
  return impactDamage;
}

function combatKernel(host) {
  const combat = host.registry && host.registry.get && host.registry.get('combat');
  if (combat && combat.kernel) return combat.kernel;
  const actions = host.registry && host.registry.get && host.registry.get('actions');
  return actions && actions.kernel ? actions.kernel : null;
}

function entityById(state, id) {
  return state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) || null : null;
}

// fh2 tk-shatter: is this body carrying a live cryo lock at the contact tick? Reads the
// combat runtime the status owner wrote (never creates combat state).
function hasActiveCryoLock(state, entity, tick) {
  return cryoLockStacksFromRuntime(combatantRuntimeForEntity(state, entity), tick) > 0;
}

// fh2 tk-shatter: a cryo shard striking a body deals its stamped share of the shattering
// impact on contact, whatever the kernel's generic wreck law would score. Null for every
// ordinary body (the receipt stands as authored).
function shatterContactDamageOf(other) {
  const data = other && other.data;
  if (!data || data.fracturePiece !== 'shatter') return null;
  const damage = Number(data.shatterContactDamage);
  return Number.isFinite(damage) && damage > 0 ? damage : null;
}

// FIGHT-13 — scale the kernel's contact damage for hot capital debris. Ordinary bodies
// read scale 1, so the receipt stands as authored; only a stamped capital fragment decays.
function scaledImpactForHotDebris(receipt, other, state) {
  const base = Math.max(0, Number(receipt && receipt.impactDamage) || 0);
  if (!(base > 0)) return 0;
  return base * hotDebrisContactScale(other, state && state.simTime);
}

function pairKey(aId, bId) {
  const a = String(aId);
  const b = String(bId);
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

function positiveMass(entity) {
  return Math.max(0.1, finite(entity && (entity.physicsBody && entity.physicsBody.mass || entity.mass), 1)) * bracedHeftOf(entity);
}

function nonNegativeTick(value) {
  return Math.max(0, Math.trunc(finite(value)));
}

function helmLossFromTumbleStatus(status, tick) {
  if (!status || !status.data) return 0;
  if (!Number.isInteger(status.applyTick) || status.applyTick !== tick) return 0;
  return Math.max(0, (status.data.until ?? 0) - (status.data.startedAt ?? 0));
}

// Sync-read scratch args for the per-contact consequence path. The callees either copy the
// fields into their own frozen payload (publishHitstunImpulse, normalizeProvenance), spread
// them (appendCombatTrace), or read synchronously (evidenceForConsequenceLive, notePendingSlam,
// resolveCollisionConsequence) — nothing retains these wrappers, so storms pay zero literals.
function snapshotCollisionConsequencePayload(p) {
  return p && p.stuntEvidence
    ? { ...p, stuntEvidence: structuredClone(p.stuntEvidence) }
    : { ...p };
}
const _evidenceArg = { tick: 0, targetId: null, otherId: null, surface: null, otherMass: 0 };
const _provenanceScratch = { actorId: null, weaponId: null, tag: null, tick: 0, rootId: null };
const _consequenceArgs = {
  target: null, other: null, exchangedMomentum: 0, tick: 0, provenance: null,
  craftDamageMultiplier: undefined, suppressCraftDamage: false, struckByLineHull: false, pos: null, normal: null,
  preSolveClosingSpeed: undefined, projectileStrike: null, uncaused: false, uncausedIsFree: false,
};
const _strikeArgs = { strikerMass: 0, closingSpeed: undefined };
const _impulseArg = {
  source: null, victimId: null, attackerId: null, attackerMass: 0, victimMass: 0,
  deltaV: 0, dirX: 0, dirZ: 0, hitSide: 1, leverArm: null, worldBody: false, provenance: null, tick: 0,
};
const _impulseDirScratch = { x: 0, z: 0 };
const _hitSidePos = { pos: null };
const _slamArg = { closingSpeed: 0, tick: 0, contact: null, striker: null, thrown: false };
const _traceArg = {};

// A ship or drone the pilot is fighting. Read after a kill too, so it never asks for a live one.
function isHostileShip(state, entity) {
  if (!entity || (entity.type !== 'ship' && entity.type !== 'drone') || entity.id === state.playerId) return false;
  return isHostileToPlayer(entity, entityById(state, state.playerId)?.team ?? 0, state);
}

// A hull that has lost its helm: tumbling, or in the recovery beat that follows.
function isLooseHull(state, entity) {
  if (!entity || (entity.type !== 'ship' && entity.type !== 'drone')) return false;
  return readTumbleStatus(state, entity) !== null || isRecovering(state, entity);
}

// Only the heavy-gun slice of a kick provenance is a "kick" for the Pilot chain (see
// PILOT_KICK_MIN_IMPULSE). readKickStamp exposes the record, not its magnitude directly; a
// stamp with neither an impulse nor a recorded magnitude (legacy/no impulse) cannot qualify.
export function kickStampQualifies(stamp) {
  if (!stamp) return false;
  const recordMagnitude = Number(stamp.record && stamp.record.magnitude);
  const impulseMagnitude = stamp.impulse
    ? Math.hypot(Number(stamp.impulse.x) || 0, Number(stamp.impulse.z) || 0) : 0;
  return Math.max(Number.isFinite(recordMagnitude) ? recordMagnitude : 0, impulseMagnitude)
    >= PILOT_KICK_MIN_IMPULSE;
}

// A Swarm champion or capital boss — the same marker set survivalWave uses to spare the boss
// from round-clear bookkeeping.
function isPilotBossBody(entity) {
  const data = entity && entity.data;
  return !!(data && data.boss != null);
}

// Higher appliedTick, else higher magnitude, else the stable provenance key.
// History order and argument order are not a vote.
function preferImpulseProvenance(left, right) {
  if (!left) return right || null;
  if (!right) return left;
  if (left.appliedTick !== right.appliedTick) {
    return left.appliedTick > right.appliedTick ? left : right;
  }
  if (left.magnitude !== right.magnitude) {
    return left.magnitude > right.magnitude ? left : right;
  }
  return provenanceCompare(left, right) <= 0 ? left : right;
}

function bestImpulseProvenance(entity, tick, observeOnly) {
  // History first. A stale latest read clears both maps, and the held copy is not in history.
  const history = readRecentImpulseProvenanceHistory(entity, tick, undefined, observeOnly);
  let best = null;
  for (const record of history) best = preferImpulseProvenance(best, record);
  const latest = readRecentImpulseProvenance(entity, tick, undefined, observeOnly);
  // Scheduling and past contact ticks inspect the cause without rewriting current attribution.
  if (observeOnly) return preferImpulseProvenance(best, latest);
  if (!latest) {
    // The latest slot was an older expired record, so that read deleted the in-window winner
    // along with it. Put the winner back before the next read.
    if (best) recordImpulseProvenance(entity, best);
    return best;
  }
  const chosen = preferImpulseProvenance(best, latest);
  return retargetHeldProvenance(entity, latest, chosen, tick);
}

// A flight hold latches whichever write is in the latest slot. When that write loses the
// equal-tick comparison, move the hold onto the winner so the long flight names the same actor
// either write order would have named while both records were still in the window.
// A same-actor hold keeps its slot object.
function retargetHeldProvenance(entity, latest, chosen, tick) {
  if (!latest || latest.holdUntilTick == null || !chosen || chosen === latest) return chosen;
  const now = Number.isInteger(tick) ? tick : 0;
  if (now > latest.holdUntilTick) return chosen;
  if ((chosen.actorId ?? null) === (latest.actorId ?? null)) return chosen;
  const age = now - chosen.appliedTick;
  if (age < 0 || age > IMPULSE_PROVENANCE_MAX_AGE_TICKS) return chosen;
  const until = latest.holdUntilTick;
  const restored = recordImpulseProvenance(entity, {
    actorId: chosen.actorId,
    weaponId: chosen.weaponId,
    tag: chosen.tag,
    appliedTick: chosen.appliedTick,
    magnitude: chosen.magnitude,
    assistChain: chosen.assistChain,
  });
  if (!restored) return chosen;
  return holdImpulseProvenance(entity, until, now, restored.appliedTick) || restored;
}

export function contactImpulseProvenance(a, b, tick, observeOnly = false) {
  return preferImpulseProvenance(
    bestImpulseProvenance(a, tick, observeOnly),
    bestImpulseProvenance(b, tick, observeOnly),
  );
}

// Same ordering as the old [a,b,c].join('\u0000') key compare — '\u0000' sorts below any id
// char, so fieldwise lexicographic order is identical without the per-compare array+join.
function provenanceCompare(a, b) {
  const aa = String(a.actorId ?? '');
  const bb = String(b.actorId ?? '');
  if (aa !== bb) return aa < bb ? -1 : 1;
  const aw = String(a.weaponId ?? '');
  const bw = String(b.weaponId ?? '');
  if (aw !== bw) return aw < bw ? -1 : 1;
  const at = String(a.tag ?? '');
  const bt = String(b.tag ?? '');
  if (at !== bt) return at < bt ? -1 : 1;
  return 0;
}

function isPotentialMasslineWhipContact(state, a, b) {
  const aThreat = DAMAGEABLE_MOTION.has(a.type) || isStationPartTankBody(a);
  const bThreat = DAMAGEABLE_MOTION.has(b.type) || isStationPartTankBody(b);
  if (!aThreat || !bThreat) return false;
  const playerState = state && state.player;
  const runtime = playerState && playerState.masslineImpacts;
  const tether = playerState && playerState.tether;
  const runtimeMassId = runtime && runtime.tracking ? runtime.massId : null;
  const tetherMassId = tether && tether.active ? tether.targetId : null;
  return contactIncludesId(a, b, runtimeMassId) || contactIncludesId(a, b, tetherMassId);
}

function isDamageBearingWhipReceipt(payload) {
  if (!payload || !Number.isFinite(payload.tick)) return false;
  if (payload.targetId == null || payload.victimId == null) return false;
  return payload.rating === 'solid' || payload.rating === 'crushing';
}

function contactIncludesId(a, b, id) {
  return id != null && (String(a.id) === String(id) || String(b.id) === String(id));
}

function craftContactKey(tick, aId, bId) {
  return `${nonNegativeTick(tick)}\u0001${pairKey(aId, bId)}`;
}

function snapshotContactPayload(payload, tick) {
  const snap = {
    tick,
    // The pair order rides along: the snapshot's normal is oriented aId→bId, and the deferred
    // resolve signs the victim's throw against exactly these ids (SFQ-B183).
    aId: payload && payload.aId != null ? payload.aId : null,
    bId: payload && payload.bId != null ? payload.bId : null,
    contactAdmitted: payload?.contactAdmitted === true,
    causalActorId: payload?.causalActorId ?? null,
    pos: Object.freeze({
      x: finite(payload && payload.pos && payload.pos.x),
      z: finite(payload && payload.pos && payload.pos.z),
    }),
    normal: Object.freeze({
      x: finite(payload && payload.normal && payload.normal.x),
      z: finite(payload && payload.normal && payload.normal.z),
    }),
  };
  if (Number.isFinite(payload && payload.preSolveClosingSpeed)) {
    snap.preSolveClosingSpeed = payload.preSolveClosingSpeed;
  }
  return Object.freeze(snap);
}

// Tags/weapon ids whose impulse records ride a body the rope or the plate itself is already
// working; none of them is a fresh contact's real cause, so they must not shadow direct_contact
// for the ram/flail identity check. Every other recorded provenance stays authoritative.
const RAM_SHADOW_ROPE_TAG = /^(massline|rope|tether|sling|whip|bridle|twin_bridle|monofilament|snarl|tow_flail|flail|ram_plate)/;
const RAM_SHADOW_ROPE_WEAPON = new Set(['massline', 'mod_ram_plate', 'mod_mass_flail_rig']);

function causalProvenanceShadowsOnlyRope(causalProvenance) {
  if (!causalProvenance || causalProvenance.tag === 'direct_contact') return true;
  if (RAM_SHADOW_ROPE_WEAPON.has(causalProvenance.weaponId)) return true;
  return RAM_SHADOW_ROPE_TAG.test(String(causalProvenance.tag || ''));
}

// Fair start (2026-12-13): blame follows the hull that drove into the other one. The pilot rams only
// when the contact's own causal actor (the body that closed along the contact normal, measured
// pre-solve by the physics owner) is the pilot AND the pre-solve closing speed reaches this bar.
// A parked pilot a Pelican drifts into cannot ram it, however hard the bounce throws the pilot.
const PLAYER_RAM_CLOSING_SPEED_WU_S = 18;

function isSwarmRun(state) {
  const run = state && state.run;
  return !!(run && run.kind === 'survival' && run.ruleset === 'swarm');
}

function hasPlayerAssistOnBody(state, entity, provenance = null) {
  if (!state || !entity || state.playerId == null) return false;
  if (readPlayerAssistChain(entity, state, OBSERVE_ONLY) != null) return true;
  if (provenance && isPlayerOwnedActor(state, provenance.actorId)
    && provenance.tag && provenance.tag !== 'direct_contact' && provenance.tag !== 'environment') {
    return true;
  }
  return false;
}

/** One body: the player's assist chain is on it, a player-owned non-contact provenance put it
 *  here, or the player energised it within the last 3 s. */
function bodyIsPlayerRooted(state, body, now, provenance = null) {
  if (hasPlayerAssistOnBody(state, body, provenance)) return true;
  return !!(body && body.data && Number(body.data.energisedUntil) > now
    && body.data.energisedBy === state.playerId);
}

/** The one answer to "did the player start this contact": either body is player-rooted. Swarm and
 *  Adventure both read it. */
function contactIsPlayerRooted(state, target, other, provenance = null) {
  const now = Number(state && state.simTime) || 0;
  return bodyIsPlayerRooted(state, target, now, provenance) || bodyIsPlayerRooted(state, other, now);
}

function isPassiveLooseBody(state, entity, now) {
  if (!entity) return true;
  const type = entity.type;
  if (type !== 'asteroid' && type !== 'wreck' && type !== 'debris'
    && type !== 'payload' && type !== 'cargo_pod') return false;
  const d = entity.data;
  if (d && Number(d.energisedUntil) > now) {
    if (!isSwarmRun(state) || d.energisedBy === state.playerId
      || readPlayerAssistChain(entity, state, OBSERVE_ONLY) != null) {
      return false;
    }
  }
  if (d && (d.killMachineAnvilId != null || d.killMachineId != null || d.hazard === true
    || d.machinery === true || d.hazardKind != null || d.hazardType != null
    || d.freightString != null)) return false;
  const line = state.player && state.player.tether;
  const impacts = state.player && state.player.masslineImpacts;
  if ((line && line.active && line.targetId === entity.id)
    || (impacts && impacts.tracking && impacts.massId === entity.id)) return false;
  // Do NOT read post-solve entity.vel here: Rapier emits physics:impact AFTER solving the
  // bounce, so an AI ship colliding with a resting rock or 6t brood-remain payload kicks that
  // body to 50-100 WU/s post-solve. Any truly thrown, kicked, fielded, or blasted loose body
  // already carries energisedUntil, player tether custody, or non-contact impulse provenance.
  if (readPlayerAssistChain(entity, state, OBSERVE_ONLY) != null) return false;
  const prov = readRecentImpulseProvenance(entity, state.tick);
  if (prov) {
    // Outside Swarm a body the player moved by any means — a nudge included — is caused (R11:
    // "neither the player nor a hazard has moved"). Only Swarm treats cruising bumps as passive.
    if (!isSwarmRun(state) && prov.actorId === state.playerId) return false;
    if (isPlayerOwnedActor(state, prov.actorId)
      && prov.tag !== 'direct_contact' && prov.tag !== 'environment') return false;
    if (!isSwarmRun(state) && prov.tag && prov.tag !== 'direct_contact' && prov.tag !== 'environment'
      && prov.tag !== 'starter_pulse_plink') return false;
  }
  return true;
}

/** The pilot drove into this contact: the physics owner named the pilot as its causal actor and the
 *  pre-solve closing speed reaches the ram bar. A tie (no causal actor) is nobody's ram. */
function pilotDroveIntoContact(state, contact) {
  if (!contact || contact.causalActorId == null || contact.causalActorId !== state.playerId) return false;
  return finite(contact.preSolveClosingSpeed) >= PLAYER_RAM_CLOSING_SPEED_WU_S;
}

function isPassivePlayerBump(state, target, player, provenance, ramPlate, contact = null) {
  if (!state || !player || player.id !== state.playerId) return false;
  if (ramPlate) return false;
  if (player.flags?.boosting || pilotLaunching(state, player)) return false;
  if (bracedHeftOf(player) > 1) return false;   // planting the hull in its way is the ram
  const derived = player.data && player.data.derived;
  if (derived && (derived.towFlail || (Number(derived.ramDamageDealtMult) || 0) > 0)) return false;
  if (pilotHas(state, 'juggernaut_ram_plate') || pilotHas(state, 'juggernaut_snowplough')
    || pilotHas(state, 'juggernaut_iron_hull')) return false;
  if (readPlayerAssistChain(target, state, OBSERVE_ONLY) != null) return false;
  // Pinball Rush suppresses the boost flag for its whole dash, so the boosting test above
  // cannot see it; the maneuver's own dash phase is the deliberate act.
  const maneuverStatus = state.heroManeuverRuntime?.heroManeuverStatus;
  if (maneuverStatus?.mode === 'pinball' && maneuverStatus?.phase === 'pinball_dash') return false;
  if (isSwarmRun(state)) {
    if (provenance && isPlayerOwnedActor(state, provenance.actorId)
      && provenance.tag !== 'direct_contact' && provenance.tag !== 'environment') return false;
    // SWARM-TRUTH-1: in Swarm, non-boost cruising bumps without Ram Plate / Tow Flail / Juggernaut
    // are passive cruising bumps — never lethal rams and never assist-chain roots.
    return true;
  }
  // Adventure: the pilot's own hull rams only what it drove into. A rope record on the pilot's
  // body (the line pulling the pilot) says nothing about who closed on whom, so it no longer
  // turns a hauler drifting into a towing pilot into the pilot's ram.
  return !pilotDroveIntoContact(state, contact);
}

function isStaticWallBody(entity) {
  if (!entity || entity.type !== 'station') return false;
  const d = entity.data;
  if (d && (d.roomKind === 'furnace' || d.roomKind === 'shutter' || d.roomKind === 'crusher'
    || d.killMachineAnvilId != null || d.killMachineId != null || d.hazard === true
    || d.machinery === true || d.hazardKind != null)) return false;
  return true;
}

function isContactHazardBody(entity) {
  const od = entity && entity.data;
  if (!od) return false;
  if (od.killMachineAnvilId != null || od.killMachineId != null || od.hazard === true
    || od.machinery === true || od.hazardKind != null || od.freightString != null) return true;
  if (od.roomMachineDormant === true) return false;
  if (od.roomKind === 'furnace' || od.roomKind === 'shutter' || od.roomKind === 'crusher') return true;
  if (od.hazardType != null && !isStaticWallBody(entity)) return true;
  return false;
}

// R11 / 03 §5 / ledger D19 / SWARM-TRUTH-1 — the calm world's safety net. A contact is a mere
// bump (no kill, no tumble, <= 15 % hull) when nothing deliberate caused it:
//  - in Swarm, nothing kills an enemy on collision or arena hazard contact unless the player put
//    one of the bodies there (weapon hit, tether throw, power field, boost ram, player charge, or
//    a player-rooted chain within 3 hops / 4 s + 2 s tumbling);
//  - outside Swarm, Adventure contact hazards, loose hulls and charging heavies keep authored law.
/** Something the pilot rammed has gone on into a ship or a tank that is no enemy of his. That is an accident, not his attack. */
function isStrayRam(state, target, other) {
  if (!other || other.id === state.playerId || target.id === state.playerId
    || !(DAMAGEABLE_MOTION.has(target.type) || isStationPartTankBody(target))) return false;
  const chain = readPlayerAssistChain(other, state, OBSERVE_ONLY);
  if (chain?.rootVerb !== 'boost_ram') return false;
  // Raiders fly on team 1, and one that has not picked its fight yet is still a raider. So does the law.
  const ai = target.data?.ai;
  if (target.team === 1 && !ai?.lawful && !ai?.passive) return false;
  return !isHaulPrey(state, target, entityById(state, state.playerId));
}

function isUncausedContact(state, target, other, provenance, ramPlate, pilotDealtMult = 1, contact = null) {
  if (ramPlate || pilotDealtMult !== 1 || !state || target.id === state.playerId) return false;
  const swarm = isSwarmRun(state);
  if (isLagrangeSlingshot(other, Number(state.simTime) || 0)) return false;
  const line = state.player && state.player.tether;
  const impacts = state.player && state.player.masslineImpacts;
  const lineIds = [line && line.active ? line.targetId : null, impacts && impacts.tracking ? impacts.massId : null];
  if (lineIds.some((id) => id != null && (id === target.id || id === other.id))) return false;
  if (isStrayRam(state, target, other)) return true;
  const now = Number(state.simTime) || 0;
  if (swarm) {
    if (other.id === state.playerId) {
      return isPassivePlayerBump(state, target, other, provenance, ramPlate, contact);
    }
    if (isContactHazardBody(other)) {
      return !bodyIsPlayerRooted(state, target, now, provenance);
    }
    return !contactIsPlayerRooted(state, target, other, provenance);
  }
  // Non-Swarm (Adventure / authored arena): keep full authored contact physics.
  if (isLooseHull(state, target) || isLooseHull(state, other)) return false;
  const energisedUntil = Math.max(Number(target.data && target.data.energisedUntil) || 0, Number(other.data && other.data.energisedUntil) || 0);
  if (energisedUntil > now) return false;
  if (isContactHazardBody(other)) return false;
  // A charging heavy hull (e.g., Bruiser rush) bowling a lighter ship is an authored collision.
  if (other.type === 'ship' && other.id !== state.playerId && other.flags && other.flags.boosting
    && positiveMass(other) >= HEAVY_AS_TERRAIN_MASS && positiveMass(target) < HEAVY_AS_TERRAIN_MASS) {
    return false;
  }
  if (other.id === state.playerId) {
    return isPassivePlayerBump(state, target, other, provenance, ramPlate, contact);
  }
  const passiveCounterpart = other.type === 'ship'
    || isStaticWallBody(other)
    || isPassiveLooseBody(state, other, now);
  if (!provenance) return passiveCounterpart;
  if (provenance.actorId === state.playerId) return false;
  if (provenance.tag === 'starter_pulse_plink') {
    return passiveCounterpart && !contactIsPlayerRooted(state, target, other, provenance);
  }
  if (provenance.tag !== 'direct_contact' && provenance.tag !== 'environment') return false;
  if (provenance.actorId == null || provenance.actorId === target.id) {
    return passiveCounterpart && !contactIsPlayerRooted(state, target, other, provenance);
  }
  const actor = entityById(state, provenance.actorId);
  if (!actor) return passiveCounterpart && !contactIsPlayerRooted(state, target, other, provenance);
  if (actor.id === state.playerId) return isPassivePlayerBump(state, target, actor, provenance, ramPlate, contact);
  if (actor.type === 'ship' || isStaticWallBody(actor)) return true;
  return isPassiveLooseBody(state, actor, now);
}

const ENERGISED_S = 3;
// Swarm's assist chain carries three hand-offs; outside Swarm the energise hand-off stays at the
// two hops SWING-01 was measured at (03 §5).
const ENERGISED_MAX_HOPS = ASSIST_CHAIN_MAX_HOPS;
const ADVENTURE_ENERGISED_MAX_HOPS = 2;
function energiseByContact(state, target, other, playerDeliberateRam = false, propagatedChain = null) {
  if (!target || !target.data || target.id === state.playerId) return;
  const now = Number(state.simTime) || 0;
  const td = target.data;
  const until = Math.min(now + ENERGISED_S,
    propagatedChain ? propagatedChain.startedAt + ENERGISED_S : Infinity,
    Number(other?.data?.energisedUntil) > now ? other.data.energisedUntil : Infinity);
  if (!(until > now)) return;
  if (isSwarmRun(state)) {
    // SWARM-TRUTH-1: in Swarm, energise-by-contact only propagates a player-rooted chain within
    // hops <= 3 (or stamps hop 0 on a deliberate player boost/ram-plate strike).
    if (playerDeliberateRam) {
      td.energisedUntil = until;
      td.energisedHop = 0;
      td.energisedBy = state.playerId;
      return;
    }
    if (!propagatedChain || propagatedChain.hops > ENERGISED_MAX_HOPS) return;
    if (Number(td.energisedUntil) > now && td.energisedBy === state.playerId
      && (Number(td.energisedHop) || 0) <= propagatedChain.hops) return;
    td.energisedUntil = until;
    td.energisedHop = propagatedChain.hops;
    td.energisedBy = state.playerId;
    return;
  }
  const od = other && other.data;
  const otherHop = od && Number(od.energisedUntil) > now ? (Number(od.energisedHop) || 0) : 0;
  if (otherHop >= ADVENTURE_ENERGISED_MAX_HOPS) return; // the chain stops after two hand-offs
  if (Number(td.energisedUntil) > now && (Number(td.energisedHop) || 0) === 0) return; // keep a direct stamp
  td.energisedUntil = until;
  td.energisedHop = otherHop + 1;
  if (od && od.energisedBy != null) td.energisedBy = od.energisedBy;
}

function explicitContactProvenance(payload, tick) {
  if (!payload || payload.causalActorId == null) return null;
  const actorId = payload.causalActorId;
  if (typeof actorId === 'number' && !Number.isFinite(actorId)) return null;
  if (typeof actorId !== 'number' && (typeof actorId !== 'string' || actorId.length === 0)) return null;
  return Object.freeze({
    actorId,
    weaponId: null,
    tag: 'direct_contact',
    appliedTick: tick,
  });
}

export function playerRamPlateImpact(entity, playerId, tick, provenance, state) {
  if (!entity || entity.id !== playerId) return null;
  if (!provenance || provenance.actorId !== playerId || provenance.tag !== 'direct_contact') return null;
  const derived = entity.data?.derived;
  // MASS FLAIL RIG (derived.towFlail): a player contact while towing a real load carries the
  // load into the strike — the multiplier grows with the tethered body's mass, so what you drag
  // IS the damage. No live tow, no flail; the ram-plate path below keeps its own law.
  if (derived?.towFlail) {
    const tether = state && state.player && state.player.tether;
    const towed = tether && tether.active && tether.targetId != null && state.entities
      && typeof state.entities.get === 'function' ? state.entities.get(tether.targetId) : null;
    const towedMassT = towed && towed.alive !== false ? Math.max(0, Number(towed.mass) || 0) : 0;
    if (towedMassT > TOW_FLAIL_MIN_MASS_T) {
      return {
        damageMultiplier: Math.min(
          TOW_FLAIL_MAX_MULT,
          1 + ((towedMassT - TOW_FLAIL_MIN_MASS_T) / TOW_FLAIL_MASS_PER_POINT),
        ),
        provenance: {
          actorId: playerId,
          weaponId: 'mod_mass_flail_rig',
          tag: 'tow_flail',
          appliedTick: tick,
        },
      };
    }
  }
  const damageMultiplier = clampNumber(finite(derived?.ramDamageDealtMult), 0, 4);
  if (!(damageMultiplier > 0)) return null;
  return {
    damageMultiplier,
    provenance: {
      actorId: playerId,
      weaponId: 'mod_ram_plate',
      tag: 'ram_plate',
      appliedTick: tick,
    },
  };
}

// Shared by every collision-consequence producer (this system and masslineThrow's tangent
// meeting): the lethal packet must carry the same frozen provenance block or combat's kill
// receipt cannot tell a thrown-hull slam from an unauthored hit.
function freezeImpactLink(provenance) {
  if (!provenance || typeof provenance !== 'object') return null;
  const tag = typeof provenance.tag === 'string' ? provenance.tag : '';
  if (!tag && provenance.actorId == null) return null;
  const appliedTick = Number.isFinite(provenance.appliedTick) ? provenance.appliedTick : null;
  const holdUntilTick = Number.isFinite(provenance.holdUntilTick) ? provenance.holdUntilTick : null;
  return Object.freeze({
    actorId: provenance.actorId ?? null,
    tag,
    appliedTick,
    holdUntilTick,
  });
}

export function buildCollisionPresentationProvenance(target, other, receipt) {
  return Object.freeze({
    position: freezeTransientPoint(receipt && receipt.pos),
    direction: freezeIncomingCollisionDirection(target, other, receipt),
    normal: freezeTransientDirection(receipt && receipt.normal),
    surface: collisionPresentationSurface(receipt && receipt.surface),
    targetVelocity: freezeTransientPoint(target && target.vel),
    // The contacted body — the body the target struck. Law reads it as the impactor it must
    // never let occlude the kill it caused.
    otherId: other && other.id != null ? other.id : null,
    otherGeneration: other ? (occupantGenerationOf(other) ?? null) : null,
    impact: Object.freeze({
      deltaV: nonNegativeFinite(receipt && receipt.deltaV),
      exchangedMomentum: nonNegativeFinite(receipt && receipt.exchangedMomentum),
      impactDamage: nonNegativeFinite(receipt && receipt.impactDamage),
    }),
    // Copy the fields. The live provenance scratch is reused on the next contact.
    provenance: freezeImpactLink(receipt && receipt.provenance),
  });
}

function freezeIncomingCollisionDirection(target, other, receipt) {
  // Direction follows the causal body's travel relative to the contacted body. A Ram Plate makes
  // the counterpart causal, so a moving rammer still reads on a stationary victim. Otherwise the
  // consequence target carries the prior impulse provenance and its motion into terrain/structure
  // is causal. The SG-02 normal remains a separate unoriented contact axis; it never supplies sign.
  const counterpartCaused = receipt && receipt.provenance
    && receipt.provenance.actorId === (other && other.id);
  const sourceVelocity = counterpartCaused ? other && other.vel : target && target.vel;
  const contactedVelocity = counterpartCaused ? target && target.vel : other && other.vel;
  return freezeTransientDirectionComponents(
    finite(sourceVelocity && sourceVelocity.x) - finite(contactedVelocity && contactedVelocity.x),
    finite(sourceVelocity && sourceVelocity.z) - finite(contactedVelocity && contactedVelocity.z),
  );
}

function collisionPresentationSurface(value) {
  return value === 'terrain' || value === 'craft' || value === 'structure' ? value : null;
}

function freezeTransientPoint(value) {
  return Object.freeze({ x: finite(value && value.x), z: finite(value && value.z) });
}

function freezeTransientDirection(value) {
  return freezeTransientDirectionComponents(
    finite(value && value.x),
    finite(value && value.z),
  );
}

function freezeTransientDirectionComponents(x, z) {
  const length = Math.hypot(x, z);
  return length > 1e-9 ? Object.freeze({ x: x / length, z: z / length }) : null;
}

function nonNegativeFinite(value) {
  return Math.max(0, finite(value));
}

