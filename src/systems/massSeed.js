// PQ-011 / SF-11 — Deployable Anchor Mass Seed.
//
// The player launches a contained-mass/frame-lock device into open space. It travels a fixed,
// deterministic ballistic trajectory (bounded deployable), frame-locks into a STATIC Rapier
// anchor through the physics-authority membrane (never an ordinary body with fake astronomical
// mass), serves as a Massline tether anchor for a bounded lifetime, warns before expiry, and
// collapses safely — expiry/destruction while tethered cuts the attachment through the combat
// attachment authority with an exact reason, never leaving a ghost constraint.
//
// Ownership:
//   • Owns the 'massSeed' entity lifecycle and the state.massSeed receipt subtree only.
//   • Tether eligibility is DATA on the entity (data.massSeed.tetherEligible); tetherGameplay
//     stays the only latch authority and reads that flag through its normal attachable gate.
//   • Tether cuts route through kernel.attachments.cut(...) — never direct joint/entity edits.
//   • The locked body is authored via entity.physicsBody (dynamic:false, fixed) and rebuilt by
//     the physics owner on authored material/revision changes; this system never touches Rapier.
//   • Deploy cooldown persists on state.player.massSeed.cooldownUntil (player-blob single writer
//     for this feature). Seed ENTITIES are temporary and never serialize (save policy: normalize
//     away with a clean tether/target release — see _onSaveLoaded).
//
// Determinism: the travel path is a pure function of (deployedAt, spawnPos, dir, travelSpeed,
// travelTimeS) evaluated against state.simTime. No rng, no wall clock, no accumulation drift.
// The 47a golden never presses deploy, so the system is a strict no-op there.

import { finite } from '../core/math.js';
import { selectRopePivot } from '../combat/targetSelect.js';
import { lockedBody, resolveAimPoint } from '../combat/aimPoint.js';
import { powerPressPoint } from '../data/powerVerbBindings.js';
import { MASS_SEED_DEF, MASS_SEED_CUT_REASONS } from '../data/massSeed.js';
import { Masks, occupantGenerationOf } from '../core/entity.js';
import { grabbableRow, grabbableRowsNear, lightGrabOf } from '../core/battle/lightGrab.js';
import { shouldSyncPhysicsBodyEntity, isDynamicPhysicsBodyEntity, queuePhysicsImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { powerContact, powerOutcome, pilotPowerCooldownScale, pilotPowerDepthScale, pilotPowerReachScale } from './powerVerbs.js';
import { haulHolds } from '../combat/haulState.js';

const TRAVEL_MATERIAL = 'projectile'; // ghost collider family: zero solver contacts in flight
const ANCHOR_MATERIAL = 'rock';       // solid fixed body once frame-locked
const COMBAT_PROFILE_ID = 'combat_profile_tether_anchor';

// A staked body holds for four seconds as an immovable anchor. It stays a
// DYNAMIC body (a fixed one cannot carry a Line: the attachment authority rejects a joint against
// a static body) but is ballasted to the seed's own containment mass and held by a stiff spring,
// so rope load and rams buy it almost no motion. It is flagged as a massline anchor for the same
// hold, and everything (solver mass, inertia, anchor flag, entity mass) is restored when the
// stake ends, so a hull that was pinned is an ordinary dynamic ship again.
const PIN_V2_HOLD_S = 4;
const PIN_V2_OMEGA = 18;        // 1/s: stiff enough that a ram is under 2 WU
const PIN_V2_MAX_ACCEL = 12000; // wu/s²: how hard the ballast fights a displacement

/** Make a staked body immovable in practice; returns what has to be restored, or null. */
export function ballastStakedBody(target) {
  const body = target && target.physicsBody;
  if (!body || !target.pos) return null;
  const keep = {
    mass: body.mass,
    inertiaY: body.inertiaY,
    entityMass: target.mass,
    anchor: target.data ? target.data.masslineAnchor : undefined,
  };
  const mass = MASS_SEED_DEF.effectiveMass;
  const inertiaY = Math.max(finite(body.inertiaY, 0) * Math.max(1, mass / Math.max(0.1, finite(body.mass, 1))), mass * 100);
  target.physicsBody = {
    ...body,
    mass,
    inertiaY,
    revision: Math.max(0, Math.trunc(finite(body.revision))) + 1,
  };
  target.mass = mass;
  if (target.data) target.data.masslineAnchor = true;
  if (target.vel) { target.vel.x = 0; target.vel.y = 0; target.vel.z = 0; }
  target.angVel = 0;
  return keep;
}

/** Give a body its own motion back when its stake ends (expiry, cut, boundary, save). */
export function unballastStakedBody(target, keep) {
  if (!target || !keep) return;
  const body = target.physicsBody;
  if (body) {
    target.physicsBody = {
      ...body,
      mass: keep.mass != null ? keep.mass : body.mass,
      inertiaY: keep.inertiaY != null ? keep.inertiaY : body.inertiaY,
      revision: Math.max(0, Math.trunc(finite(body.revision))) + 1,
    };
  }
  if (keep.entityMass != null) target.mass = keep.entityMass;
  if (target.data) {
    if (keep.anchor === undefined) delete target.data.masslineAnchor;
    else target.data.masslineAnchor = keep.anchor;
  }
}

function defaultRuntime() {
  return {
    schemaVersion: 1,
    phase: 'idle',
    seedId: null,
    ownerId: null,
    deployedAt: 0,
    lockAt: 0,
    activeAt: 0,
    warnAt: 0,
    expireAt: 0,
    collapseAt: 0,
    collapseReason: null,
    spawnPos: { x: 0, z: 0 },
    dir: { x: 1, z: 0 },
    lockPos: { x: 0, z: 0 },
    travelSpeed: MASS_SEED_DEF.travelSpeed,
    travelTimeS: MASS_SEED_DEF.travelTimeS,
    lastDenial: null,
    // Replaced seeds mid-collapse-beat (bounded, oldest force-finished past the cap). The tracked
    // lifecycle fields below belong to the NEWEST seed; without this side slot a replacement
    // deploy would orphan the old entity as an immortal ghost (caught by the cap test).
    dying: [],
  };
}

// Cap on simultaneous collapse beats from replacement spam. One beat is 0.45s; even mashing the
// deploy verb every tick can stack ~27 — the cap force-finishes the oldest so the array and the
// entity count stay bounded regardless of input abuse.
const DYING_CAP = 8;

function ensureRuntime(state) {
  const ms = state.massSeed;
  if (ms && ms.schemaVersion === 1) return ms;
  state.massSeed = defaultRuntime();
  return state.massSeed;
}

function ensurePlayerSeed(state) {
  const player = state.player || (state.player = {});
  const ps = player.massSeed;
  if (ps && Number.isFinite(ps.cooldownUntil)) return ps;
  player.massSeed = { cooldownUntil: 0 };
  return player.massSeed;
}

function nowOf(state) {
  return Number.isFinite(state.simTime) ? state.simTime : state.tick / 60;
}

// Pin is placed by the hand, like Pull and Bomb. A gun lock can steady
// a stake on that very hull, but cannot redirect a cast on another body.
function pinAim(state) {
  const input = state.input;
  const point = powerPressPoint(state, 'pin')
    ?? (input?.aimIntentActive && !input.aimFromIdleStick ? input.aimWorld : null);
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) return resolveAimPoint(state);
  const lock = lockedBody(state);
  if (lock && Math.hypot(point.x - lock.pos.x, point.z - lock.pos.z)
      <= finite(lock.radius, 0) + MASS_SEED_DEF.stake.pickPad) {
    return { x: point.x, z: point.z, targetId: lock.id };
  }
  return point;
}

function pinPosition(pos) {
  return { x: pos.x, y: finite(pos.y), z: pos.z };
}

/**
 * Where a Pin would launch and lock right now: the deploy's own published, exact rule (lockPos is
 * a pure function of spawn, direction, speed and travel time). The deploy and the held-key preview
 * (row 493) both read it.
 */
export function massSeedLaunchPlan(player, state) {
  const aim = pinAim(state);
  const dir = deployDirection(player, state, aim);
  const spawnDistance = finite(player.radius, 6) + MASS_SEED_DEF.radius + MASS_SEED_DEF.spawnGap;
  const spawnPos = {
    x: player.pos.x + dir.x * spawnDistance,
    y: finite(player.pos.y),
    z: player.pos.z + dir.z * spawnDistance,
  };
  // OVH-01c2 conjurer_wide_bore — the pin's reach: ×1.4 with the node, in the SAME plan the
  // deploy and the row-493 preview read, so the marker never drifts from it.
  const reach = MASS_SEED_DEF.travelSpeed * MASS_SEED_DEF.travelTimeS * pilotPowerReachScale(state);
  // R17: the post lands AT the cursor (clamped to the reach), not at a fixed distance.
  const aimDistance = aim && Number.isFinite(aim.x) && Number.isFinite(aim.z)
    ? Math.hypot(aim.x - spawnPos.x, aim.z - spawnPos.z) : reach;
  const travelDistance = Math.max(MASS_SEED_DEF.minReach, Math.min(reach, aimDistance));
  const travelSpeed = MASS_SEED_DEF.boltSpeed;
  const travelTimeS = travelDistance / travelSpeed;
  const lockPos = {
    x: spawnPos.x + dir.x * travelDistance,
    y: spawnPos.y,
    z: spawnPos.z + dir.z * travelDistance,
  };
  return { dir, spawnPos, lockPos, travelSpeed, travelTimeS, reach };
}

/** Bodies a Pin may stake: anything that moves under physics, except the player and devices. */
const UNSTAKEABLE_TYPES = new Set(['massSeed', 'projectile', 'charge', 'bomb', 'mine', 'pickup', 'beacon', 'fieldEmitter']);
function stakeable(entity, state) {
  return !!(entity && entity.alive !== false && entity.id !== state.playerId && entity.pos
    && !UNSTAKEABLE_TYPES.has(entity.type) && !haulHolds(state, entity.id) && !(entity.flags && entity.flags.docked)
    && shouldSyncPhysicsBodyEntity(entity) && isDynamicPhysicsBodyEntity(entity));
}

function withinStakeReach(player, body, reach) {
  return Math.hypot(body.pos.x - player.pos.x, body.pos.z - player.pos.z) <= reach + finite(body.radius, 0);
}

/** How far from the ship a Pin can stake a body. Past it, the press plants a post. */
export function massSeedStakeReach(player, state) {
  return MASS_SEED_DEF.travelSpeed * MASS_SEED_DEF.travelTimeS * pilotPowerReachScale(state)
    + finite(player.radius, 6) + MASS_SEED_DEF.radius + MASS_SEED_DEF.spawnGap;
}

/** Stake a valid lock or the nearest body under the cursor. A miss plants a post. */
export function massSeedStakeTarget(player, state) {
  return massSeedPick(player, state)?.target ?? null;
}

/**
 * What a Pin press does right now: `{ target }` stakes a body, `{ rejected, reason: 'immune' }`
 * refuses a locked body in reach that cannot be staked (an authored static boss), and null plants
 * a post. A lock beyond reach, a locked pickup or device, a station or static rock under the cursor,
 * or an invisible scripted marker never swallows the press: the post still lands, as it always has.
 */
export function massSeedPick(player, state) {
  const aim = state && state.entities ? pinAim(state) : null;
  if (!player || !player.pos || !aim || !Number.isFinite(aim.x) || !Number.isFinite(aim.z)) return null;
  const reach = massSeedStakeReach(player, state);
  // resolveAimPoint validates the lock, but its coordinates can lead a moving
  // hull by a gun's whole flight time. The Pin bolt follows the marked body.
  const locked = aim.targetId == null ? null : state.entities.get(aim.targetId) ?? grabbableRow(state, aim.targetId);
  // The Rope owns the whole haul. Keep its lock as a post even when a
  // fresh drop overlaps it and would otherwise steal the cast.
  if (locked && haulHolds(state, locked.id)) return null;
  // A locked pickup or device is never a Pin subject, so it is not "immune" either: the post lands.
  if (locked && !UNSTAKEABLE_TYPES.has(locked.type) && withinStakeReach(player, locked, reach)) {
    return locked.lightRow || stakeable(locked, state) ? { target: locked } : { rejected: locked, reason: 'immune' };
  }
  // Only stakeable bodies are candidates under the cursor; stakeable() also drops bodies with no
  // physics presence (physicsBody:false markers), so an invisible poi or snare never catches it.
  const pad = MASS_SEED_DEF.stake.pickPad;
  let best = null;
  let bestD = Infinity;
  const list = state.entityList || [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!stakeable(e, state)) continue;
    const r = Math.max(0, finite(e.radius, 0)) + pad;
    const dx = e.pos.x - aim.x;
    const dz = e.pos.z - aim.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > r * r || d2 >= bestD) continue;
    if (!withinStakeReach(player, e, reach)) continue;
    best = e;
    bestD = d2;
  }
  // A preview may read rows but must never create a body. Compare the nearest
  // eligible row to the full-body pick by the same centre distance and pad.
  const [row] = grabbableRowsNear(state, aim, pad, [], {
    limit: 1, drawn: true, accept: e => withinStakeReach(player, e, reach),
  });
  if (row && (row.pos.x - aim.x) ** 2 + (row.pos.z - aim.z) ** 2 < bestD) best = row;
  return best ? { target: best } : null;
}

/** How long a stake holds a body of this mass (s), and the most it can accelerate it (wu/s²). */
export function massSeedStakeTuning(mass) {
  const k = MASS_SEED_DEF.stake;
  const m = Math.max(0.1, finite(mass, k.refMass));
  const scale = Math.max(k.minScale, Math.min(k.maxScale, Math.sqrt(k.refMass / m)));
  const maxAccel = Math.max(k.accelMin, k.accelRef * k.accelRefMass / m);
  return { holdS: k.holdS * scale, maxAccel };
}

/** The mass the solver uses, so the stake's impulse buys exactly the acceleration it asks for. */
function stakeBodyMass(e) {
  const spec = resolvePhysicsBodySpec(e);
  return Math.max(0.1, finite(spec && spec.mass, finite(e.mass, 1)));
}

export function isStaked(state, entityId) {
  return !!state.massSeedStakes?.list?.some(rec =>
    rec.started && rec.targetId === entityId && stakeBody(state, rec));
}

function ensureStakes(state) {
  const s = state.massSeedStakes;
  if (s && s.schemaVersion === 1 && Array.isArray(s.list)) return s;
  state.massSeedStakes = { schemaVersion: 1, list: [] };
  return state.massSeedStakes;
}

// IDs can recycle while the bolt travels or while a staked ship is destroyed.
function stakeBody(state, rec) {
  const body = state.entities?.get?.(rec.targetId);
  return body && occupantGenerationOf(body) === (rec.targetGeneration ?? null) ? body : null;
}

// Same aim convention as impulse charges: aim point direction from the player when the cursor
// paints a world point, else the nose. Pure; no allocation.
function deployDirection(player, state, aw) {
  if (aw && Number.isFinite(aw.x) && Number.isFinite(aw.z)) {
    const dx = aw.x - player.pos.x;
    const dz = aw.z - player.pos.z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) return { x: dx / len, z: dz / len };
  }
  const inp = state.input;
  const angle = Number.isFinite(inp && inp.aimAngle) ? inp.aimAngle : finite(player.rot);
  return { x: Math.cos(angle), z: Math.sin(angle) };
}

export const massSeed = {
  name: 'massSeed',

  init(ctx) {
    // Re-init hygiene (tetherGameplay parity): a destroy/reinitialize cycle on a reused bus must
    // not stack duplicate lifecycle listeners. _clearSeed is idempotent, but keep the count exact.
    for (const unsubscribe of this._lifecycleUnsubs || []) unsubscribe();
    this._lifecycleUnsubs = [];
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    ensureRuntime(ctx.state);
    ensurePlayerSeed(ctx.state);
    if (this.bus && typeof this.bus.on === 'function') {
      // Lifecycle clears: a seed never crosses a sector boundary, a run restart, or a load.
      this._lifecycleUnsubs = [
        this.bus.on('sector:exit', () => this._clearSeed(MASS_SEED_CUT_REASONS.cleared, 'sector_exit')),
        this.bus.on('sector:enter', () => this._clearSeed(MASS_SEED_CUT_REASONS.cleared, 'sector_enter')),
        this.bus.on('game:new', () => this._clearSeed(MASS_SEED_CUT_REASONS.cleared, 'new_game')),
        this.bus.on('save:loaded', () => this._onSaveLoaded()),
        this.bus.on('sector:exit', () => this._clearStakes('sector_exit')),
        this.bus.on('game:new', () => this._clearStakes('new_game')),
        this.bus.on('save:loaded', () => this._clearStakes('save_loaded')),
      ];
    }
  },

  newGame() {
    this._clearSeed(MASS_SEED_CUT_REASONS.cleared, 'new_game');
    ensurePlayerSeed(this.state).cooldownUntil = 0;
  },

  update(dt, state) {
    const ms = ensureRuntime(state);
    ensurePlayerSeed(state);
    if (state.mode !== 'flight') return;
    this._handleDeploy(state, ms);
    this._tickSeed(state, ms, dt);
    this._tickStakes(state, dt);
    if (ms.phase === 'idle') ms.latchPreview = null;
  },

  // ── deploy ──────────────────────────────────────────────────────────────────────────────

  _handleDeploy(state, ms) {
    const actions = state.input && state.input.actions;
    if (!actions || !actions.deployMassSeed) return;
    actions.deployMassSeed = false;
    const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    if (!player || !player.alive) return;
    if (player.flags && player.flags.docked) return;
    if (state.ui && state.ui.screenStack && state.ui.screenStack.length > 0) return;

    const now = nowOf(state);
    const ps = ensurePlayerSeed(state);
    if (now < ps.cooldownUntil) {
      ms.lastDenial = { reason: 'cooldown', at: now, readyAt: ps.cooldownUntil };
      this.bus.emit('massSeed:deployDenied', { reason: 'cooldown', readyAt: ps.cooldownUntil });
      powerOutcome(this.bus, state, 'pin', 'cooldown', { readyAt: ps.cooldownUntil });
      return;
    }

    // R17: cast ON a body, Pin stakes that body where the bolt hits it. The post in space is left
    // alone (a stake is not a post), and the stake has its own, shorter recharge.
    const pick = massSeedPick(player, state);
    if (pick?.rejected) {
      powerOutcome(this.bus, state, 'pin', pick.reason, { target: pick.rejected });
      return;
    }
    const choice = pick?.target;
    const stakeTarget = choice?.lightRow ? lightGrabOf(state)?.take(choice.id) : choice;
    if (choice && !stakeTarget) {
      powerOutcome(this.bus, state, 'pin', 'miss', { target: choice });
      return;
    }
    if (stakeTarget) {
      this._beginStake(state, player, stakeTarget, now, ps);
      return;
    }

    // Deterministic replacement: deploying while a seed is live retires it into a bounded
    // collapse beat (the mirror is about to be handed to the new seed, so the old one's beat
    // is tracked in ms.dying — never orphaned).
    if (ms.phase !== 'idle') {
      this._retireLiveSeed(state, ms, MASS_SEED_CUT_REASONS.replaced);
      if (this.bus) {
        this.bus.emit('toast', { text: 'Previous Pin anchor replaced', kind: 'warn', ttl: 1.6 });
      }
    }

    const { dir, spawnPos, lockPos, travelSpeed, travelTimeS } = massSeedLaunchPlan(player, state);

    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return;
    const deployedAt = now;
    const lockAt = deployedAt + travelTimeS;
    const activeAt = lockAt + MASS_SEED_DEF.lockingS;
    // OVH-01c2 conjurer_deep_cast — a held Pin key deepens the anchor it releases: its hold
    // scales with the same depth curve the other aimed powers use (×1 at a tap, ×1.5 at 1.2 s).
    const expireAt = activeAt + MASS_SEED_DEF.anchorTtlS * pilotPowerDepthScale(state, 'pin');
    const warnAt = expireAt - MASS_SEED_DEF.warningS;
    const entity = spawnEntity({
      type: 'massSeed',
      pos: { ...spawnPos },
      vel: { x: 0, z: 0 },
      rot: Math.atan2(dir.z, dir.x),
      radius: MASS_SEED_DEF.radius,
      mass: MASS_SEED_DEF.effectiveMass,
      hull: MASS_SEED_DEF.hull,
      hullMax: MASS_SEED_DEF.hull,
      collides: true,
      // Deployed-device category (same family as mines): projectile sweeps may hit it in ANY
      // phase — there is no protected window — while ships never broadphase against it.
      collisionMask: Masks.PROJECTILE,
      physicsBody: {
        dynamic: false,
        ccd: false,
        material: TRAVEL_MATERIAL,
        mass: MASS_SEED_DEF.bodyMass,
        radius: MASS_SEED_DEF.radius,
      },
      team: player.team,
      ownerId: player.id,
      data: {
        kind: 'mass_seed',
        massSeed: true,
        ownerId: player.id,
        combatProfileId: COMBAT_PROFILE_ID,
        // Massline scoring contract seam (src/combat/masslineTargetScoring.js): with
        // effectiveMass >= MASSIVE_ANCHOR_MIN_MASS this classifies the seed as a massive anchor
        // for selection grammar. The Rapier body is FIXED and never sees this number.
        masslineAnchor: true,
        massSeedState: {
          phase: 'travel',
          tetherEligible: false,
          deployedAt,
          lockAt,
          activeAt,
          warnAt,
          expireAt,
        },
      },
    });
    if (!entity) return powerOutcome(this.bus, state, 'pin', 'full', { pos: lockPos });

    ms.phase = 'travel';
    ms.seedId = entity.id;
    ms.ownerId = player.id;
    ms.deployedAt = deployedAt;
    ms.lockAt = lockAt;
    ms.activeAt = activeAt;
    ms.warnAt = warnAt;
    ms.expireAt = expireAt;
    ms.collapseAt = 0;
    ms.collapseReason = null;
    ms.spawnPos = spawnPos;
    ms.dir = dir;
    ms.lockPos = lockPos;
    ms.travelSpeed = travelSpeed;
    ms.travelTimeS = travelTimeS;
    ms.lastDenial = null;

    powerOutcome(this.bus, state, 'pin', 'post', {
      target: { id: entity.id, occupantGeneration: entity.occupantGeneration, pos: lockPos },
    });
    this.bus.emit('massSeed:deployed', {
      seedId: entity.id,
      ownerId: player.id,
      spawnPos: { ...spawnPos },
      lockPos: { ...lockPos },
      lockAt,
      activeAt,
      expireAt,
    });
    // FB-010: the deploy voice is the authored sfx_massseed_deploy, routed in audioSystem from
    // the event above — the generic menu-register 'confirm' blip is retired, not doubled.
  },

  // ── stakes (R17: Pin cast on a body) ───────────────────────────────────────────────────────

  _beginStake(state, player, target, now, ps) {
    const stakes = ensureStakes(state);
    const dist = Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
    const flightS = Math.max(0, dist - finite(target.radius, 0)) / MASS_SEED_DEF.boltSpeed;
    // The Pin is the four-second immovable anchor.
    const { maxAccel } = massSeedStakeTuning(stakeBodyMass(target));
    // A second stake on the same body refreshes it instead of stacking two springs.
    for (let i = stakes.list.length - 1; i >= 0; i--) {
      if (stakes.list[i].targetId !== target.id) continue;
      unballastStakedBody(stakeBody(state, stakes.list[i]), stakes.list[i].frozen);
      stakes.list.splice(i, 1);
    }
    const rec = {
      targetId: target.id,
      targetGeneration: occupantGenerationOf(target),
      ownerId: player.id,
      castAt: now,
      startAt: now + flightS,
      endAt: now + flightS + PIN_V2_HOLD_S * pilotPowerDepthScale(state, 'pin'),
      maxAccel,
      started: false,
      pos: pinPosition(target.pos),
    };
    stakes.list.push(rec);
    ps.cooldownUntil = now + MASS_SEED_DEF.stake.cooldownS * pilotPowerCooldownScale(state, 'pin');
    this.bus.emit('massSeed:stakeCast', {
      targetId: target.id, targetGeneration: rec.targetGeneration, ownerId: player.id,
      from: pinPosition(player.pos), to: { ...rec.pos },
      startAt: rec.startAt, endAt: rec.endAt, mass: finite(target.mass, 0),
    });
  },

  _tickStakes(state, dt) {
    const stakes = state.massSeedStakes;
    if (!stakes || !Array.isArray(stakes.list) || stakes.list.length === 0) return;
    const now = nowOf(state);
    const step = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
    for (let i = stakes.list.length - 1; i >= 0; i--) {
      const rec = stakes.list[i];
      const target = stakeBody(state, rec);
      const gone = !target || target.alive === false || !target.pos;
      const immune = !gone && !stakeable(target, state);
      if (gone || immune || now >= rec.endAt) {
        if (!rec.started) powerOutcome(this.bus, state, 'pin', immune ? 'immune' : 'miss',
          { target: { id: rec.targetId, occupantGeneration: rec.targetGeneration, pos: rec.pos } });
        if (!gone) unballastStakedBody(target, rec.frozen);
        stakes.list.splice(i, 1);
        if (rec.started) {
          this.bus.emit('massSeed:stakeReleased', {
            targetId: rec.targetId, targetGeneration: rec.targetGeneration, reason: gone ? 'target_lost' : 'expired', pos: { ...rec.pos },
          });
        }
        continue;
      }
      if (now < rec.startAt) continue; // the bolt is still in flight
      if (!rec.started) {
        rec.started = true;
        rec.pos.x = target.pos.x;
        rec.pos.y = finite(target.pos.y);
        rec.pos.z = target.pos.z;
        const contact = powerContact(target, -finite(target.vel?.x), -finite(target.vel?.z), 'stake');
        rec.frozen = ballastStakedBody(target);
        powerOutcome(this.bus, state, 'pin', 'staked', {
          contacts: [contact], readyAt: state.player.massSeed.cooldownUntil,
        });
        selectRopePivot(state, target, rec.ownerId);
        this.bus.emit('massSeed:staked', {
          targetId: rec.targetId, targetGeneration: rec.targetGeneration, pos: { ...rec.pos }, endAt: rec.endAt,
          holdS: rec.endAt - rec.startAt, maxAccel: rec.maxAccel,
          mass: finite(rec.frozen ? rec.frozen.entityMass : target.mass, 0),
        });
      }
      // Critically damped spring toward the stake point, through the physics membrane. The
      // body's own thrust and anything that hits it fight a capped acceleration: it strains.
      // The ballasted body and stiff spring keep the strain under 2 WU for the hold.
      const springOmega = PIN_V2_OMEGA;
      const springCap = PIN_V2_MAX_ACCEL;
      const ex = target.pos.x - rec.pos.x;
      const ey = finite(target.pos.y) - rec.pos.y;
      const ez = target.pos.z - rec.pos.z;
      const vx = finite(target.vel && target.vel.x);
      const vy = finite(target.vel && target.vel.y);
      const vz = finite(target.vel && target.vel.z);
      let ax = -springOmega * springOmega * ex - 2 * springOmega * vx;
      let ay = -springOmega * springOmega * ey - 2 * springOmega * vy;
      let az = -springOmega * springOmega * ez - 2 * springOmega * vz;
      const a = Math.hypot(ax, ay, az);
      if (a > springCap) { ax *= springCap / a; ay *= springCap / a; az *= springCap / a; }
      const mass = stakeBodyMass(target);
      queuePhysicsImpulse(target, { x: ax * step * mass, y: ay * step * mass, z: az * step * mass },
        { tick: state.tick, provenance: 'pin_stake' });
    }
  },

  _clearStakes(why) {
    const state = this.state;
    if (!state || !state.massSeedStakes) return;
    const list = state.massSeedStakes.list || [];
    for (const rec of list) {
      if (rec.started) {
        unballastStakedBody(stakeBody(state, rec), rec.frozen);
        this.bus.emit('massSeed:stakeReleased', { targetId: rec.targetId, targetGeneration: rec.targetGeneration, reason: why, pos: { ...rec.pos } });
      }
    }
    state.massSeedStakes = { schemaVersion: 1, list: [] };
  },

  // ── lifecycle tick ───────────────────────────────────────────────────────────────────────

  _tickSeed(state, ms) {
    this._tickDying(state, ms);
    if (ms.phase === 'idle' || ms.seedId == null) return;
    const entity = state.entities && state.entities.get ? state.entities.get(ms.seedId) : null;
    if (!entity || entity.alive === false) {
      ms.latchPreview = null;
      // A collapse already in progress owns the lifecycle: _beginCollapse cut the tether and
      // emitted massSeed:collapsing with the ORIGINAL reason. A kill landing inside the 0.45s
      // beat (the seed stays damageable by design) merely finishes that collapse on schedule —
      // it must not re-emit a destroyed/collapsing/collapsed trio with a flipped reason or
      // restart the cooldown clock from the kill instant.
      if (ms.phase === 'collapsing') {
        if (nowOf(state) >= ms.collapseAt) this._finishCollapse(state, ms, entity);
        return;
      }
      // The entity left the world without a lifecycle clear: destroyed by weapons/blast (the
      // kernel kills on hull 0) or force-killed. Cut the tether with the exact destruction
      // reason before the attachment orphan sweep can rename it.
      this._onSeedEntityLost(state, ms);
      return;
    }
    const now = nowOf(state);
    const seedState = entity.data && entity.data.massSeedState;
    const player = state.entities.get(state.playerId);
    publishMassSeedLatchPreview(state, entity, aimOnSeed(player, entity, state));
    switch (ms.phase) {
      case 'travel': {
        const elapsed = Math.max(0, Math.min(now - ms.deployedAt, ms.travelTimeS));
        const d = ms.travelSpeed * elapsed;
        entity.pos.x = ms.spawnPos.x + ms.dir.x * d;
        entity.pos.y = ms.spawnPos.y;
        entity.pos.z = ms.spawnPos.z + ms.dir.z * d;
        entity.rot = Math.atan2(ms.dir.z, ms.dir.x) + elapsed * MASS_SEED_DEF.travelSpinRadS;
        if (now >= ms.lockAt) this._beginFrameLock(state, ms, entity);
        break;
      }
      case 'locking': {
        if (now >= ms.activeAt) {
          ms.phase = 'active';
          if (seedState) {
            seedState.phase = 'active';
            seedState.tetherEligible = true;
          }
          selectRopePivot(state, entity, ms.ownerId);
          this.bus.emit('massSeed:locked', {
            seedId: ms.seedId,
            pos: pinPosition(entity.pos),
            expireAt: ms.expireAt,
          });
          // FB-010: the lock lands as the authored sfx_massseed_lock_chord (audioSystem routing);
          // the generic 'lock_acquired' cue is retired so the chord is heard once.
          this.bus.emit('presentation:vfxCue', {
            id: 'massSeed.frameLock',
            lane: 'utility',
            particles: 18,
            lights: 1,
            magnitude: 0.8,
            position: pinPosition(entity.pos),
            material: 'energy',
            sourceId: ms.seedId,
            targetId: null,
            flashReduced: true,
          });
        }
        break;
      }
      case 'active': {
        if (now >= ms.expireAt) { this._beginCollapse(state, ms, MASS_SEED_CUT_REASONS.expired); break; }
        if (now >= ms.warnAt) {
          ms.phase = 'warning';
          if (seedState) seedState.phase = 'warning';
          this.bus.emit('massSeed:warning', {
            seedId: ms.seedId,
            expireAt: ms.expireAt,
            remainingS: ms.expireAt - now,
          });
          this.bus.emit('toast', { text: 'Pin slipping', kind: 'warn', ttl: 2.5 });
          // FB-010: the warning voice is the authored quickening sfx_massseed_warning
          // (audioSystem routing); the generic 'alert' menu blip is retired.
        }
        break;
      }
      case 'warning': {
        if (now >= ms.expireAt) this._beginCollapse(state, ms, MASS_SEED_CUT_REASONS.expired);
        break;
      }
      case 'collapsing': {
        if (now >= ms.collapseAt) this._finishCollapse(state, ms, entity);
        break;
      }
      default:
        break;
    }
  },

  _beginFrameLock(state, ms, entity) {
    // Deterministic velocity reconciliation: the frame lock lands EXACTLY on the published lock
    // point with zero residual velocity, then the physics owner rebuilds the body as a solid
    // fixed anchor (ghost → rock triggers the record rebuild through the ordinary spec match).
    entity.pos.x = ms.lockPos.x;
    entity.pos.y = ms.lockPos.y;
    entity.pos.z = ms.lockPos.z;
    entity.vel.x = 0;
    entity.vel.y = 0;
    entity.vel.z = 0;
    entity.angVel = 0;
    entity.rot = Math.atan2(ms.dir.z, ms.dir.x);
    this._authorBodyMaterial(state, entity, ANCHOR_MATERIAL);
    ms.phase = 'locking';
    const seedState = entity.data && entity.data.massSeedState;
    if (seedState) seedState.phase = 'locking';
    this.bus.emit('massSeed:locking', {
      seedId: ms.seedId,
      pos: pinPosition(entity.pos),
      activeAt: ms.activeAt,
    });
  },

  // Mid-life authored-spec mutation. The SG-02 static layer only re-evaluates records on
  // physicsStaticVersion change (entity add/remove), so a material/revision flip alone would
  // NEVER be seen: the anchor body would stay a ghost at the SPAWN pose, and a tether created
  // after lock would span from the lock point to a stale body — instant overload (caught by the
  // anchor-load test). Bumping the version is the sanctioned invalidation: the next physics sync
  // re-evaluates statics, recordMatchesSpec sees the revision/material change, and the record is
  // rebuilt as a solid fixed body at the CURRENT entity.pos. Rare (≤3× per lifecycle) and cheap
  // (fast-path spec match for every other static).
  _authorBodyMaterial(state, entity, material) {
    const body = entity.physicsBody && typeof entity.physicsBody === 'object' ? entity.physicsBody : {};
    if (body.material === material) return;
    entity.physicsBody = {
      ...body,
      schemaVersion: body.schemaVersion || 1,
      dynamic: false,
      ccd: false,
      material,
      mass: MASS_SEED_DEF.bodyMass,
      radius: MASS_SEED_DEF.radius,
      revision: Math.max(0, Math.trunc(finite(body.revision))) + 1,
    };
    const index = state && state.entityIndex;
    if (index && Number.isFinite(index.physicsStaticVersion)) index.physicsStaticVersion++;
  },

  // ── collapse / destroy / clear ───────────────────────────────────────────────────────────

  // Replacement path: the old seed is cut, ghosted, and retired into ms.dying for its 0.45s
  // collapse beat, because the mirror's lifecycle fields are immediately handed to the new seed.
  // (Using _beginCollapse here would orphan the old entity the moment the mirror moved on.)
  _retireLiveSeed(state, ms, reason) {
    const oldId = ms.seedId;
    this._cutSeedTethers(state, oldId, reason);
    const now = nowOf(state);
    const entity = state.entities && state.entities.get ? state.entities.get(oldId) : null;
    if (!entity || entity.alive === false) {
      // Already dead (killed mid-collapse; possibly swept, so oldId may already sit on the entity
      // id free-list). A dying entry would track a RECYCLABLE id, and _finishDying would kill
      // whatever entity holds that id 0.45s from now — including the replacement this very deploy
      // is about to spawn (the LIFO recycler hands it the same id). No live body, no beat:
      // complete the retired seed's lifecycle synchronously instead.
      this.bus.emit('massSeed:collapsing', { seedId: oldId, reason });
      this.bus.emit('massSeed:collapsed', { seedId: oldId, reason });
      return;
    }
    const seedState = entity.data && entity.data.massSeedState;
    if (seedState) {
      seedState.phase = 'collapsing';
      seedState.tetherEligible = false;
    }
    this._authorBodyMaterial(state, entity, TRAVEL_MATERIAL); // contacts off for the collapse beat
    this.bus.emit('presentation:vfxCue', {
      id: 'massSeed.collapse',
      lane: 'utility',
      particles: 24,
      lights: 1,
      magnitude: 0.9,
      position: pinPosition(entity.pos),
      material: 'energy',
      sourceId: oldId,
      targetId: null,
      flashReduced: true,
    });
    this.bus.emit('massSeed:collapsing', { seedId: oldId, reason });
    if (!Array.isArray(ms.dying)) ms.dying = [];
    ms.dying.push({ id: oldId, despawnAt: now + MASS_SEED_DEF.collapseS, reason });
    while (ms.dying.length > DYING_CAP) this._finishDying(state, ms, ms.dying[0]);
  },

  _tickDying(state, ms) {
    const dying = ms && ms.dying;
    if (!Array.isArray(dying) || dying.length === 0) return;
    const now = nowOf(state);
    for (let i = dying.length - 1; i >= 0; i--) {
      if (now < dying[i].despawnAt) continue;
      this._finishDying(state, ms, dying[i]);
    }
  },

  _finishDying(state, ms, entry) {
    if (ms && Array.isArray(ms.dying)) {
      const index = ms.dying.indexOf(entry);
      if (index >= 0) ms.dying.splice(index, 1);
    }
    const entity = state.entities && state.entities.get ? state.entities.get(entry.id) : null;
    // Recycled-id guard: by despawn time entry.id may have been swept and reissued to a DIFFERENT
    // entity (LIFO free-list) — the tracked replacement seed or an unrelated spawn. Only the
    // retired seed itself may be killed by its beat: it is always type 'massSeed' and never the
    // currently tracked seed (a single live seed exists, so anything tracked is the newer one).
    if (entity && entity.alive !== false && entity.type === 'massSeed' && entry.id !== ms.seedId) {
      entity.alive = false;
    }
    this.bus.emit('massSeed:collapsed', { seedId: entry.id, reason: entry.reason });
  },

  // Force-finish every retired seed (lifecycle clear / tracked-seed loss paths) so a collapse
  // beat never outlives the feature state that owns it — no ghost entities across boundaries.
  _flushDying(state, ms) {
    if (!ms || !Array.isArray(ms.dying)) return;
    for (const entry of [...ms.dying]) this._finishDying(state, ms, entry);
  },

  _attachmentsService() {
    const actions = this.registry && this.registry.get && this.registry.get('actions');
    if (actions && actions.kernel && actions.kernel.attachments) return actions.kernel.attachments;
    const combat = this.registry && this.registry.get && this.registry.get('combat');
    const kernel = combat && typeof combat.ensureKernel === 'function' ? combat.ensureKernel() : combat && combat.kernel;
    return kernel && kernel.attachments ? kernel.attachments : null;
  },

  _cutSeedTethers(state, seedId, reason) {
    const attachments = this._attachmentsService();
    const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
    if (!attachments || typeof attachments.cut !== 'function' || !byId) return 0;
    let cut = 0;
    for (const attachment of Object.values(byId)) {
      if (!attachment || attachment.state !== 'active' || attachment.targetId !== seedId) continue;
      const result = attachments.cut(attachment.id, null, reason);
      if (result && result.ok) {
        cut++;
        this.bus.emit('massSeed:tetherCut', {
          seedId,
          attachmentId: attachment.id,
          ownerId: attachment.ownerId,
          reason,
        });
      }
    }
    return cut;
  },

  _beginCollapse(state, ms, reason) {
    const entity = state.entities && state.entities.get ? state.entities.get(ms.seedId) : null;
    this._cutSeedTethers(state, ms.seedId, reason);
    const now = nowOf(state);
    ms.phase = 'collapsing';
    ms.collapseReason = reason;
    ms.collapseAt = now + MASS_SEED_DEF.collapseS;
    if (entity && entity.alive !== false) {
      const seedState = entity.data && entity.data.massSeedState;
      if (seedState) {
        seedState.phase = 'collapsing';
        seedState.tetherEligible = false;
      }
      this._authorBodyMaterial(state, entity, TRAVEL_MATERIAL); // contacts off for the collapse beat
      this.bus.emit('presentation:vfxCue', {
        id: 'massSeed.collapse',
        lane: 'utility',
        particles: 24,
        lights: 1,
        magnitude: 0.9,
        position: pinPosition(entity.pos),
        material: 'energy',
        sourceId: ms.seedId,
        targetId: null,
        flashReduced: true,
      });
    }
    this.bus.emit('massSeed:collapsing', { seedId: ms.seedId, reason });
    if (reason === MASS_SEED_CUT_REASONS.expired || reason === MASS_SEED_CUT_REASONS.destroyed) {
      this.bus.emit('audio:cue', { id: 'sfx_explosion_small', gain: 0.45 });
    }
  },

  _finishCollapse(state, ms, entity) {
    const reason = ms.collapseReason || MASS_SEED_CUT_REASONS.expired;
    if (entity && entity.alive !== false) entity.alive = false;
    // Cooldown starts only when the LAST seed actually leaves the field — a replacement deploy
    // already launched its successor and never restarts the clock.
    if (reason !== MASS_SEED_CUT_REASONS.replaced) {
      // OVH-01c2 conjurer_quick_cast — the pin's recovery reads the pilot record (×0.75).
      ensurePlayerSeed(state).cooldownUntil = nowOf(state)
        + MASS_SEED_DEF.cooldownS * pilotPowerCooldownScale(state, 'pin');
    }
    this.bus.emit('massSeed:collapsed', { seedId: ms.seedId, reason });
    this._flushDying(state, ms);
    const denial = ms.lastDenial;
    state.massSeed = defaultRuntime();
    state.massSeed.lastDenial = denial;
  },

  _onSeedEntityLost(state, ms) {
    const reason = MASS_SEED_CUT_REASONS.destroyed;
    this._cutSeedTethers(state, ms.seedId, reason);
    // Bounded local cue on death (same pooled id as the expiry collapse): the kill itself may
    // leave no seed-specific visual otherwise. The dead entity is usually still present this
    // tick (pre-sweep); lockPos is the truthful fallback for an already-swept corpse.
    const corpse = state.entities && state.entities.get ? state.entities.get(ms.seedId) : null;
    const pos = corpse && corpse.pos ? corpse.pos : ms.lockPos;
    this.bus.emit('presentation:vfxCue', {
      id: 'massSeed.collapse',
      lane: 'utility',
      particles: 24,
      lights: 1,
      magnitude: 0.9,
      position: { x: pos.x, z: pos.z },
      material: 'energy',
      sourceId: ms.seedId,
      targetId: null,
      flashReduced: true,
    });
    this.bus.emit('massSeed:destroyed', { seedId: ms.seedId, reason });
    this.bus.emit('massSeed:collapsing', { seedId: ms.seedId, reason });
    ensurePlayerSeed(state).cooldownUntil = nowOf(state)
      + MASS_SEED_DEF.cooldownS * pilotPowerCooldownScale(state, 'pin');
    this.bus.emit('massSeed:collapsed', { seedId: ms.seedId, reason });
    this.bus.emit('audio:cue', { id: 'sfx_explosion_small', gain: 0.45 });
    this._flushDying(state, ms);
    const denial = ms.lastDenial;
    state.massSeed = defaultRuntime();
    state.massSeed.lastDenial = denial;
  },

  _clearSeed(reason, why) {
    const state = this.state;
    if (!state) return;
    const ms = ensureRuntime(state);
    if (ms.phase === 'idle' || ms.seedId == null) return;
    this._cutSeedTethers(state, ms.seedId, reason);
    const entity = state.entities && state.entities.get ? state.entities.get(ms.seedId) : null;
    if (entity && entity.alive !== false) entity.alive = false;
    this._flushDying(state, ms);
    this.bus.emit('massSeed:cleared', { seedId: ms.seedId, reason, why });
    state.massSeed = defaultRuntime();
  },

  // Save policy: NORMALIZE AWAY. Seed entities never serialize (not the player, not persistent),
  // so a loaded world contains no seed. The restored combat blob may still carry the attachment
  // that targeted the pre-save seed; cut it here with the exact lifecycle reason — before the
  // attachment orphan sweep would otherwise report a bare 'target_lost' — then reset the mirror.
  // Save/Continue therefore never duplicates the seed and never restores an orphan tether.
  _onSaveLoaded() {
    this._clearSeed(MASS_SEED_CUT_REASONS.cleared, 'save_loaded');
  },
};

// Test/consumer seam: is this entity currently a legal Massline latch target? Kept as a pure
// export so tetherGameplay's attachable gate and the focused tests share one truth.
export function isMassSeedTetherEligible(entity) {
  if (!entity || entity.type !== 'massSeed' || entity.alive === false) return false;
  const seedState = entity.data && entity.data.massSeedState;
  return !!(seedState && seedState.tetherEligible === true);
}

// The latch preview names the seed as the anchor and whether it will hold.
// Eligibility is the flag isMassSeedTetherEligible already publishes. Locking stays ineligible.
export function massSeedLatchPreview(entity) {
  if (!entity || entity.type !== 'massSeed' || entity.alive === false) return null;
  const seedState = entity.data && entity.data.massSeedState;
  const phase = seedState && seedState.phase || null;
  const eligible = isMassSeedTetherEligible(entity);
  return {
    targetId: entity.id,
    occupantGeneration: entity.occupantGeneration ?? null,
    isMassSeedTetherEligible: eligible,
    phase,
    word: seedStateWord(phase, eligible),
    x: entity.pos && entity.pos.x,
    y: finite(entity.pos?.y),
    z: entity.pos && entity.pos.z,
  };
}

function seedStateWord(phase, eligible) {
  if (phase === 'locking') return 'LOCKING';
  if (eligible) return 'HOLDS';
  if (phase === 'travel') return 'SETTLING';
  if (phase === 'collapsing') return 'FAILING';
  return 'SEED';
}

// Aim on the seed publishes the preview. A miss clears only that seed.
// Does not write the acquisition receipt — a locking seed stays unacquirable.
export function publishMassSeedLatchPreview(state, entity, aiming) {
  if (!state) return null;
  const ms = ensureRuntime(state);
  if (!aiming || !entity) {
    if (!entity || (ms.latchPreview && ms.latchPreview.targetId === entity.id)) ms.latchPreview = null;
    return null;
  }
  const preview = massSeedLatchPreview(entity);
  ms.latchPreview = preview;
  return preview;
}

function aimOnSeed(player, entity, state) {
  if (!player || !player.pos || !entity || !entity.pos || entity.alive === false) return false;
  const aim = state && state.input && state.input.aimWorld;
  if (!aim || !Number.isFinite(aim.x) || !Number.isFinite(aim.z)) return false;
  const radius = Math.max(0, Number(entity.radius) || 0) + 6;
  const dx = aim.x - entity.pos.x;
  const dz = aim.z - entity.pos.z;
  return dx * dx + dz * dz <= radius * radius;
}
