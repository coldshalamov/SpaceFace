// Countermeasures / EW system (goal P1-7).
//
// Gives homing missiles real counterplay beyond pure dodging. Ships equipped with a countermeasure
// utility module (mod_chaff_dispenser_m / mod_decoy_buoy_s / mod_ecm_jammer_l) can deploy it on a
// cooldown:
//   CHAFF — breaks missile locks on the deploying ship (resets attackers' lockProgress) AND diverts
//           a fraction of in-flight missiles targeting the ship toward a decoy cloud (they fly
//           harmlessly toward the cloud origin until their TTL expires). The classic missile-defense.
//   DECOY — breaks locks partially AND, for the buoy's whole duration, re-baits ANY seeker that
//           crosses the buoy's water: the missile re-attacks the buoy point, not the ship. A bait
//           verb — you place it ahead of the fight, not behind you. Dropped while boosting, the
//           buoy's body copies the hull's velocity and keeps flying on that line.
//   ECM   — jams homing guidance: any missile within the effect radius has its turnRate zeroed for
//           the effect duration (it flies straight, easy to dodge). Also partially breaks locks.
//
// POINT-DEFENSE SERVO (mod_pds_servo_s) rides the same system as the autonomous defensive verb:
// a fitted servo kills the nearest hostile projectile inside its ring on a cooldown — no keybind,
// no deploy; it is always on while fitted.
//
// Deploy trigger: the player presses the countermeasure keybind (default X, remappable); AI ships
// auto-deploy when a live inbound missile targets them. Effects are timed
// (durationS) and cooldown-gated (cooldownS) — NOT consumable ammo, keeping the equipment loop simple.
//
// A refused press is never a silent drop: _tryDeploy emits countermeasure:denied {kind, reason,
// readyIn} on every denied branch and, for the player, raises the one-voice alert + shared deny
// cue (the same channels the weapons/mining vents use). Presentation reads live readiness via
// countermeasureReadiness() — the sim stays the single writer.
//
// Integration: reads e.data.fittings + MODULES to find the equipped countermeasure; reads/writes
// e.data.combat for the cooldown timer + active-effect state; diverts missiles by rewriting their
// data.targetId to a decoy; jams by zeroing data.turnRate (read by weapons._steerHoming). Pure sim
// state — the VFX (chaff puff / ECM shimmer) is emitted via bus events for the renderer to pick up.

import { MODULE_BY_ID } from '../data/modules.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { entityMembershipVersion } from '../world/livingWorldViews.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { suppressDefeatedLock, targetIdentityGeneration } from '../ai/perception.js';
import {
  isPdScreenActor, ensurePdSaturation, pdSaturationAllows, beginPdIntercept,
} from '../ai/pdScreen.js';


/** A broken lock cannot be rebuilt on the same contact until this observation window passes. */
export const LOCK_REACQUIRE_S = 1.2;

export function suppressBrokenLock(combat, targetId, simTime, holdS = LOCK_REACQUIRE_S) {
  if (!combat) return combat;
  combat.lockTarget = null;
  combat.lockProgress = 0;
  combat.lockGeneration = (combat.lockGeneration | 0) + 1;
  combat.lockSuppressTargetId = targetId;
  combat.lockSuppressUntil = (Number(simTime) || 0) + holdS;
  return combat;
}

/** True only for the contact whose guidance was just broken. A different target is a new observation. */
export function lockLineageSuppressed(combat, targetId, simTime) {
  if (!combat || targetId == null) return false;
  return combat.lockSuppressTargetId === targetId
    && (Number(simTime) || 0) < (Number(combat.lockSuppressUntil) || 0);
}

/**
 * BREAK ROLL (FND-PLAY-BREAK-ROLL) — the roll shakes every lock on the hull at once.
 * Flight owns the dodge; THIS owner decides lock loss, exactly as chaff decides it above: each
 * shooter's combat lock is suppressed through suppressBrokenLock (+ perception), and each live
 * round releases its target and flies on along its last heading. A released round may re-lock
 * only after BREAK_RELOCK_S and only if the ship is back inside its seeker cone — the 100°
 * half-cone weapons guidance enforces (MISSILE_SEEKER_CONE in weapons.js), NOT the 25° shooter
 * lock cone — relockBrokenSeekers, ticked from update(), owns that check.
 * Chaff keeps its one-lineage answer (breakOneLockLineage); the break is deliberately all-locks.
 */
export const BREAK_RELOCK_S = 0.6;
export const BREAK_RELOCK_CONE_RAD = 100 * Math.PI / 180;
const BREAK_RELOCK_COS = Math.cos(BREAK_RELOCK_CONE_RAD);

function distanceSquared3D(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z, dy = (a.y || 0) - (b.y || 0);
  return dx * dx + dz * dz + dy * dy;
}

function seekerFacingTarget(p, ship) {
  const vx = Number.isFinite(p.vel?.x) ? p.vel.x : 0;
  const vy = Number.isFinite(p.vel?.y) ? p.vel.y : 0;
  const vz = Number.isFinite(p.vel?.z) ? p.vel.z : 0;
  const dx = ship.pos.x - p.pos.x, dz = ship.pos.z - p.pos.z;
  const dy = (ship.pos.y || 0) - (p.pos.y || 0);
  if (vy || dy) {
    // Same cone as spatial missile guidance, including straight climbs and dives.
    const speed = Math.hypot(vx, vy, vz), range = Math.hypot(dx, dy, dz);
    return speed > 1e-6 && range > 0
      && vx * dx + vy * dy + vz * dz >= BREAK_RELOCK_COS * speed * range;
  }
  if (Math.hypot(vx, vz) <= 1e-6) return false;
  let off = Math.atan2(dz, dx) - Math.atan2(vz, vx);
  while (off > Math.PI) off -= Math.PI * 2;
  while (off < -Math.PI) off += Math.PI * 2;
  return Math.abs(off) <= BREAK_RELOCK_CONE_RAD;
}

function clearBreakHeld(d) {
  delete d._breakHeldTargetId;
  delete d._breakHeldGeneration;
  delete d._breakRelockAt;
}

export function breakHomingLocks(state, ship, at = null) {
  if (!state || !ship || ship.id == null) return 0;
  const now = Number.isFinite(at) ? at : (Number(state.simTime) || 0);
  const projectiles = (state.entityIndex && state.entityIndex.projectiles) || state.entityList || [];
  const heldGeneration = targetIdentityGeneration(ship);
  const entities = state.entities;
  const suppressedShooters = new Set();
  let broken = 0;
  for (const p of projectiles) {
    if (!p || p.type !== 'projectile' || !p.alive) continue;
    const d = p.data;
    if (!d || d.kind !== 'missile' || d.diverted === true) continue;
    if (d.targetId !== ship.id) continue;
    if (d.targetGeneration != null && d.targetGeneration !== heldGeneration) continue;
    const ownerId = d.ownerId != null ? d.ownerId : p.ownerId;
    if (ownerId != null && entities && typeof entities.get === 'function'
      && !suppressedShooters.has(ownerId)) {
      suppressedShooters.add(ownerId);
      const shooter = entities.get(ownerId);
      const oc = shooter && shooter.data && shooter.data.combat;
      if (shooter && shooter.alive !== false && oc && oc.lockTarget === ship.id
        && (oc.lockProgress || 0) > 0) {
        const lineage = {
          shooterId: ownerId,
          targetId: ship.id,
          generation: oc.lockGeneration | 0,
          targetGeneration: heldGeneration,
        };
        suppressBrokenLock(oc, ship.id, now);
        oc.lockTargetGeneration = heldGeneration;
        if (Array.isArray(shooter.data.perceptionContacts)) {
          shooter.data.perceptionContacts = suppressDefeatedLock(
            shooter.data.perceptionContacts, lineage);
        }
      }
    }
    d._breakHeldTargetId = ship.id;
    d._breakHeldGeneration = d.targetGeneration != null ? d.targetGeneration : heldGeneration;
    d._breakRelockAt = now + BREAK_RELOCK_S;
    d.targetId = null;
    d.guidanceBroken = true;
    broken++;
  }
  if (broken > 0) {
    // Wake the quiet latch: relockBrokenSeekers must tick even when no ship carries a
    // countermeasure module (the break needs no fitting).
    const rt = state.countermeasureRuntime || (state.countermeasureRuntime = {});
    rt.breakWake = true;
  }
  return broken;
}

/** Re-locks held rounds whose hold has expired and whose ship is back in the seeker cone.
 * Returns how many rounds are still held (the breakWake latch reads it). */
export function relockBrokenSeekers(state, at = null) {
  if (!state) return 0;
  const now = Number.isFinite(at) ? at : (Number(state.simTime) || 0);
  const projectiles = (state.entityIndex && state.entityIndex.projectiles) || state.entityList || [];
  const entities = state.entities;
  let remaining = 0;
  for (const p of projectiles) {
    if (!p || p.type !== 'projectile') continue;
    const d = p.data;
    if (!d || d._breakHeldTargetId == null) continue;
    if (!p.alive || d.diverted === true || (d.seeker && (d.returned || d.turnRate === 0))) {
      clearBreakHeld(d);
      continue;
    }
    if (now < (Number(d._breakRelockAt) || 0)) { remaining++; continue; }
    const ship = entities && typeof entities.get === 'function'
      ? entities.get(d._breakHeldTargetId) : null;
    if (!ship || ship.alive === false || !ship.pos || !p.pos
      || (d._breakHeldGeneration != null
        && d._breakHeldGeneration !== targetIdentityGeneration(ship))) {
      clearBreakHeld(d);
      continue;
    }
    if (seekerFacingTarget(p, ship)) {
      d.targetId = d._breakHeldTargetId;
      d.targetGeneration = d._breakHeldGeneration != null
        ? d._breakHeldGeneration : targetIdentityGeneration(ship);
      d.guidanceBroken = false;
      clearBreakHeld(d);
    } else {
      remaining++;
    }
  }
  return remaining;
}


// Find the equipped countermeasure module def + its config on a ship's fittings, or null.
function equippedCountermeasure(fittings) {
  if (!fittings) return null;
  for (const id of fittings) {
    if (!id) continue;
    const def = MODULE_BY_ID.get(id);
    const cm = def && def.mods && def.mods.countermeasure;
    if (cm) return { moduleId: id, def, cm };
  }
  return null;
}

// Find the equipped point-defense servo config on a ship's fittings, or null. Same pattern as the
// countermeasure block: the config object is read from the fitting at runtime, not folded into
// derived stats, so a deployed servo always matches the module the hull actually carries.
function equippedPointDefense(fittings) {
  if (!fittings) return null;
  for (const id of fittings) {
    if (!id) continue;
    const def = MODULE_BY_ID.get(id);
    const pds = def && def.mods && def.mods.pointDefense;
    if (pds) return { moduleId: id, def, cfg: pds };
  }
  return null;
}

// FB-018: a fitted weapon carrying `intercepts: true` is a PD source too — the flak turret's
// flag is real. The hull's intercept-capable guns answer as ONE battery (the mounts volley
// together), one shot per the authored cadence, chance per shot, inside the turret arc. The
// kill charges the weapon's energyCost — the same field the gun spends when it fires. Enemies
// carry their mounts on data.weapons, not data.fittings, which is why the PD-screen escort's
// curtain was decorative before this pass.
function interceptWeaponChannel(data, runtime = null) {
  const mounts = data && Array.isArray(data.weapons) ? data.weapons : null;
  if (!mounts || !mounts.length) return null;
  let best = null;
  for (const w of mounts) {
    const subsystem = runtime?.subsystems?.[w.subsystemId || 'subsystem_weapon'];
    if (subsystem && (subsystem.destroyed === true || subsystem.effectiveDisabled === true)) continue;
    // Resolved mount records carry the def fields verbatim (`...base` in resolveEnemyWeapon);
    // a bare {id} entry falls back to the catalog row.
    const rec = w.intercepts === true ? w : WEAPON_BY_ID.get(w.defId || w.id);
    if (!rec || rec.intercepts !== true) continue;
    if (!best || (Number(rec.interceptChance) || 0) > (Number(best.interceptChance) || 0)) best = rec;
  }
  if (!best) return null;
  return {
    radius: Math.max(1, Number(best.range) || 0),
    cooldownS: Math.max(0.1, Number(best.interceptCooldownS) || 0.5),
    chance: Math.min(1, Math.max(0, Number(best.interceptChance) || 0)),
    arcRad: (Number(best.turretArcDeg) || 360) * Math.PI / 180,
    energyCost: Math.max(0, Number(best.energyCost) || 0),
    weaponId: best.defId || best.id,
  };
}

// Projectiles inside the forward hemisphere only: the turret arc is the honest coverage — a
// shot crossing behind the beam line is safe. Arc 360 covers everything (module servo ring).
function projectileInArc(projectile, ship, arcRad) {
  if (!arcRad || arcRad >= Math.PI * 2 - 1e-6) return true;
  const rot = Number.isFinite(ship.rot) ? ship.rot : 0;
  const bearing = Math.atan2(projectile.pos.z - ship.pos.z, projectile.pos.x - ship.pos.x);
  let d = bearing - rot;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= arcRad / 2;
}

const CM_KIND_WORD = Object.freeze({ chaff: 'Chaff deployed', ecm: 'ECM jamming active', decoy: 'Decoy buoy broadcasting' });
const CM_KIND_AUDIO = Object.freeze({ chaff: 'cm_chaff', ecm: 'cm_ecm', decoy: 'cm_chaff' });

// Per-ship countermeasure runtime state lives on e.data.cm (lazily initialized).
function ensureCm(e) {
  if (!e.data.cm) e.data.cm = { cooldownT: 0, effectT: 0, effect: null };
  return e.data.cm;
}

// A finite stock (live block, else the fitting) is a magazine. Unset stays the cooldown
// dispenser — not an empty tube. Callers must not raise this number on a refusal.
function liveCountermeasureStock(cm, cfg) {
  if (cm && Number.isFinite(cm.stock)) return cm.stock;
  if (cfg && Number.isFinite(cfg.stock)) {
    cm.stock = cfg.stock;
    return cm.stock;
  }
  return null;
}

// Quiet latch skips ship walks when no CM/PDS interest.

/** Membership / fittings rescan while latched (0.5 s @ 60 Hz). */
const CM_QUIET_RESCAN_TICKS = 30;

/** Membership lanes for the quiet latch — the CM/PDS interest census reads ships only. */
const COUNTERMEASURES_QUIET_LANES = ['shipLike'];

function publishCmQuiet(state, latched) {
  if (!state) return;
  const rt = state.countermeasureRuntime || (state.countermeasureRuntime = {});
  rt.quietLatched = !!latched;
}

function shipHasCountermeasureInterest(e) {
  if (!e || e.alive === false || e.type !== 'ship') return false;
  const data = e.data;
  if (!data) return false;
  const cm = data.cm;
  if (cm && ((cm.cooldownT > 0) || (cm.effectT > 0) || cm.effect)) return true;
  const pds = data.pds;
  if (pds && pds.cooldownT > 0) return true;
  // FB-018: an intercept-capable gun is point-defense interest even with no utility modules —
  // escorts carry flak on data.weapons, not fittings.
  if (interceptWeaponChannel(data)) return true;
  const fittings = data.fittings;
  if (!fittings) return false;
  if (equippedCountermeasure(fittings)) return true;
  if (equippedPointDefense(fittings)) return true;
  return false;
}

function anyCountermeasureInterest(state) {
  const ships = countermeasureShipCandidates(state);
  for (let i = 0; i < ships.length; i++) {
    if (shipHasCountermeasureInterest(ships[i])) return true;
  }
  return false;
}

export const countermeasures = {
  name: 'countermeasures',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this._cmQuiet = null;
    this._subs = [];
    this._projectileScratch = [];
    this._diag = {
      threatSpatialQueries: 0,
      effectSpatialQueries: 0,
      projectileCandidates: 0,
    };
    // Same wake contract as the sibling latches: entity-index version is monotonic, but a run
    // boundary still gets an explicit drop so a stale armed record can never straddle a game.
    if (this.bus && typeof this.bus.on === 'function') {
      const wake = () => {
        this._cmQuiet = null;
        publishCmQuiet(this.state, false);
      };
      this._subs.push(this.bus.on('game:new', wake));
      this._subs.push(this.bus.on('game:newGame', wake));
      this._subs.push(this.bus.on('save:loaded', wake));
    }
  },

  newGame() {
    this._cmQuiet = null;
    publishCmQuiet(this.state, false);
  },

  destroy() {
    for (const off of this._subs || []) { if (typeof off === 'function') off(); }
    this._subs = [];
  },

  update(dt, state) {
    if (state.mode !== 'flight') {
      publishCmQuiet(state, false);
      return;
    }
    ensureCountermeasureRuntime(this);
    resetCountermeasureDiagnostics(this._diag);

    // Quiet Ceres / open flight: four full ships walks every tick even when nobody carries a
    // countermeasure or PDS. Latch when the roster has no CM/PDS interest; wake on deploy input,
    // entity-index membership, live cm/pds timers, or a 0.5 s rescan for mid-life fitting changes.
    const inpEarly = state.input;
    const deployEdge = !!(inpEarly && inpEarly.deployCountermeasure);
    const membership = entityMembershipVersion(state, COUNTERMEASURES_QUIET_LANES);
    const tick = state.tick | 0;
    // A break roll needs no fitting, so its relock watch wakes the latch the same way a
    // deploy press does (breakHomingLocks sets the flag; relockBrokenSeekers clears it).
    const breakWake = !!(state.countermeasureRuntime && state.countermeasureRuntime.breakWake);
    let quiet = this._cmQuiet;
    const sinceArm = tick - (quiet ? (quiet.armedTick | 0) : tick);
    if (quiet
      && membership != null
      && !deployEdge
      && !breakWake
      && quiet.membership === membership
      && sinceArm >= 0 && sinceArm < CM_QUIET_RESCAN_TICKS) {
      state.countermeasureRuntime = state.countermeasureRuntime || {};
      state.countermeasureRuntime.diagnostics = this._diag;
      state.countermeasureRuntime.quietLatched = true;
      return;
    }
    if (!deployEdge && !breakWake && membership != null && !anyCountermeasureInterest(state)) {
      this._cmQuiet = { membership, armedTick: tick };
      state.countermeasureRuntime = state.countermeasureRuntime || {};
      state.countermeasureRuntime.diagnostics = this._diag;
      state.countermeasureRuntime.quietLatched = true;
      return;
    }
    this._cmQuiet = null;

    // 1. Tick cooldowns + active-effect timers on every ship, and expire finished effects. When an
    //    ECM effect expires, restore the turnRate on missiles it jammed (stored in _jammedTurnRate).
    for (const e of countermeasureShipCandidates(state)) {
      if (e.type !== 'ship') continue;
      const cm = e.data && e.data.cm;
      if (!cm) continue;
      // A ship destroyed mid-effect never reaches its expiry tick — release its ECM victims now.
      if (!e.alive) {
        if (cm.effect) {
          releaseEcmJams(state, e);
          cm.effect = null;
          cm.effectT = 0;
        }
        continue;
      }
      if (cm.cooldownT > 0) cm.cooldownT = Math.max(0, cm.cooldownT - dt);
      if (cm.effectT > 0) {
        // A boost-thrown buoy rides its drop vector for every live tick, including the
        // tick it expires. A buoy placed while not boosting carries a zero vector.
        if (cm.effect && cm.effect.body) stepDecoyBody(cm.effect, dt);
        cm.effectT = Math.max(0, cm.effectT - dt);
        if (cm.effectT <= 0) {
          // ECM effect ending: un-jam any missile this ship jammed (restore its real turnRate).
          if (cm.effect && cm.effect.cfg && cm.effect.cfg.kind === 'ecm') {
            releaseEcmJams(state, e);
          }
          cm.effect = null;
        }
      }
    }

    // 1b. Break-roll relocks: rounds a roll shook loose may re-lock once their 0.6 s hold
    //     expires and their ship is back in the seeker cone (the break's own owner decides).
    if (breakWake || state.countermeasureRuntime?.breakWake) {
      const stillHeld = relockBrokenSeekers(state, state.simTime);
      if (state.countermeasureRuntime) state.countermeasureRuntime.breakWake = stillHeld > 0;
    }

    // 2. Player deploy: triggered by state.input (set by a keybind in input.js). We read a flag the
    //    input system sets rather than a raw key so it's rebindable + gamepad/touch-consistent.
    const inp = state.input;
    if (inp && inp.deployCountermeasure && state.mode === 'flight' && !(state.ui && state.ui.screenStack && state.ui.screenStack.length > 0)) {
      inp.deployCountermeasure = false; // consume the edge
      const player = state.entities.get(state.playerId);
      if (player) this._tryDeploy(player);
    }

    // 3. AI auto-deploy: ships with a countermeasure deploy when a live inbound missile is on
    //    them. Cheap check — only ships that HAVE a countermeasure run the threat scan.
    for (const e of countermeasureShipCandidates(state)) {
      if (e.type !== 'ship' || !e.alive || e.id === state.playerId) continue;
      const eq = equippedCountermeasure(e.data && e.data.fittings);
      if (!eq) continue;
      const cm = ensureCm(e);
      if (cm.cooldownT > 0) continue; // on cooldown, skip the scan
      if (this._missileThreat(e, state)) this._tryDeploy(e);
    }

    // 4. Apply active effects to in-flight missiles. Chaff: divert missiles whose target is the
    //    deploying ship to a decoy. ECM: zero their turnRate so they fly straight. Both are checked
    //    per active effect (a ship may have deployed recently and still be within the effect window).
    for (const e of countermeasureShipCandidates(state)) {
      if (e.type !== 'ship' || !e.alive) continue;
      const cm = e.data && e.data.cm;
      if (!cm || !cm.effect || cm.effectT <= 0) continue;
      const cfg = cm.effect.cfg;
      const r2 = cfg.radius * cfg.radius;
      // A placed buoy keeps working after its pilot leaves. The bait point is the buoy,
      // not the hull. A boost drop's body carries the hull velocity, so the point rides
      // that line; a buoy placed while not boosting stays where it was dropped.
      const center = cfg.kind === 'decoy'
        ? diversionPoint(cm.effect) : e.pos;
      const projectiles = projectilesNear(state, center, cfg.radius, this._projectileScratch);
      if (projectiles === this._projectileScratch) this._diag.effectSpatialQueries++;
      this._diag.projectileCandidates += projectiles.length;
      for (const p of projectiles) {
        if (p.type !== 'projectile' || !p.alive) continue;
        const d = p.data;
        if (!d || d.kind !== 'missile') continue;
        // A decoy is a place, not a ship: its pull is measured from the buoy, not the broadcaster.
        if (distanceSquared3D(p.pos, center) > r2) continue;
        if (cfg.kind === 'chaff' || cfg.kind === 'decoy') {
          // Chaff answers the defeated lineage: a second shooter's missile keeps its own solution.
          // A decoy buoy is placed bait — it re-baits ANY seeker that crosses its water, lock or no.
          // A seeker already on a moving buoy has to chase the body, not the drop point.
          // This refresh does not roll again, so a later missile still sees the same draw.
          if (cfg.kind === 'decoy' && d.diverted === true && d.targetId === cm.effect.decoyId) {
            d.divertPos = diversionPoint(cm.effect);
          }
          const rng = state.rng;
          const bites = cfg.kind === 'decoy' ? true : missileMatchesLineage(d, cm.effect.lineage, p);
          // The roll stays live for the whole cloud: a later tick can still pull a seeker that
          // missed the first chance. The player line is only the rising edge, and only for a
          // round the player fired — an enemy seeker breaking off is the deployer's own problem.
          if (bites && rng && rng() < cfg.divertPct) {
            const alreadyBroken = d.guidanceBroken === true;
            d.targetId = cm.effect.decoyId;
            d.diverted = true;
            d.guidanceBroken = true;
            d.divertPos = diversionPoint(cm.effect);
            if (!alreadyBroken && this.bus && state.playerId != null) {
              const ownerId = p.ownerId != null ? p.ownerId : d.ownerId;
              if (ownerId === state.playerId) {
                const broke = cfg.kind === 'decoy' ? 'decoy' : 'chaff';
                this.bus.emit('toast', { text: `Seeker broke — ${broke}.`, kind: 'warn', ttl: 2.2 });
              }
            }
          }
        } else if (cfg.kind === 'ecm') {
          // Jam only the defeated lineage. Other seekers in the radius keep turning.
          if (!missileMatchesLineage(d, cm.effect.lineage, p)) continue;
          if (d._jammedBy !== e.id) {
            if (d._jammedTurnRate == null) d._jammedTurnRate = d._cloakTurnRate ?? d.turnRate ?? 0;
            d.turnRate = (d._jammedTurnRate || 0) * cfg.turnRateMult;
            d._jammedBy = e.id;
          }
        }
      }
    }
    // 5. Point-defense channels: an autonomous intercept verb. A fitted servo module
    //    (mod_pds_servo_s) watches its ring and kills the nearest hostile projectile inside it
    //    on its cooldown; a fitted `intercepts` weapon (wpn_flak_turret_s) answers as a second,
    //    battery-wide channel — authored chance, authored cadence, turret-arc coverage, and the
    //    weapon's own energyCost charged per kill. No lock/permission is asked; the hardware owns
    //    the trigger and positioning stays the pilot's problem. A PD-screen actor's channel is
    //    additionally saturation-capped so a screen can be flooded, never perfected. Scan only
    //    runs when a channel is ready, so an idle fleet pays nothing here.
    for (const e of countermeasureShipCandidates(state)) {
      if (e.type !== 'ship' || !e.alive) continue;
      const data = e.data;
      const eq = data && equippedPointDefense(data.fittings);
      const combatRuntime = state.combat?.entities?.[e.id] || data?.combatRuntime || null;
      const gun = data && interceptWeaponChannel(data, combatRuntime);
      if (!eq && !gun) continue;
      const pds = data.pds || (data.pds = { cooldownT: 0 });
      // The servo module keeps its own slot; the gun battery keeps `weaponCooldownT`.
      if (eq && pds.cooldownT > 0) {
        pds.cooldownT = Math.max(0, pds.cooldownT - dt);
      }
      if (gun && (pds.weaponCooldownT || 0) > 0) {
        pds.weaponCooldownT = Math.max(0, pds.weaponCooldownT - dt);
      }
      // Scratch channel records — the array, both channel objects, and their commit closures
      // were reallocated per equipped ship per tick. The channels are consumed inside this
      // same iteration, so cached records + an inline commit are identical.
      const channels = this._pdChannelScratch || (this._pdChannelScratch = []);
      channels.length = 0;
      if (eq && pds.cooldownT <= 0) {
        const ch = this._pdServoChannel || (this._pdServoChannel = {
          radius: 0, chance: 1, arcRad: Math.PI * 2, energyCost: 0, source: 'servo', weaponId: null });
        ch.radius = Math.max(1, Number(eq.cfg.radius) || 0);
        channels.push(ch);
      }
      if (gun && !(pds.weaponCooldownT > 0)) {
        const ch = this._pdGunChannel || (this._pdGunChannel = {
          radius: 0, chance: 0, arcRad: 0, energyCost: 0, source: 'weapon', weaponId: null });
        ch.radius = gun.radius; ch.chance = gun.chance; ch.arcRad = gun.arcRad;
        ch.energyCost = gun.energyCost; ch.weaponId = gun.weaponId;
        channels.push(ch);
      }
      if (!channels.length) continue;
      // A real screen can be saturated, not perfect: PD-role actors spend from the recovery
      // ledger so a missile wave that outlasts two charges leaks through.
      const sat = isPdScreenActor(e) ? ensurePdSaturation(e) : null;
      if (sat && !pdSaturationAllows(sat, state.tick)) continue;
      const scanRadius = Math.max(channels[0].radius, channels[1] ? channels[1].radius : 0);
      const projectiles = projectilesNear(state, e.pos, scanRadius, this._projectileScratch);
      if (projectiles === this._projectileScratch) this._diag.effectSpatialQueries++;
      this._diag.projectileCandidates += projectiles.length;
      for (const ch of channels) {
        if (!(ch.radius > 0)) continue;
        // Gun batteries spend the shot even when it misses — the chance roll happens at fire
        // time, same as a real gun's spread. Cheap energy keeps flak honest instead of free.
        if (ch.energyCost > 0 && (e.cap || 0) < ch.energyCost) continue;
        const target = nearestInterceptableProjectile(projectiles, e, ch.radius, ch.arcRad);
        if (!target) continue;
        // Inline the old per-channel commit closures — servo and gun each cool their own slot.
        if (ch.source === 'servo') pds.cooldownT = Math.max(0.1, Number(eq.cfg.cooldownS) || 1);
        else pds.weaponCooldownT = gun.cooldownS;
        if (ch.energyCost > 0) e.cap = Math.max(0, (e.cap || 0) - ch.energyCost);
        if (ch.chance < 1 && !(state.rng && state.rng() < ch.chance)) continue;
        if (sat) {
          if (!beginPdIntercept(sat, state.tick)) continue;
        }
        // The receipt owns the missile's own point (and motion) — the target is about to be
        // retired, so listeners must never have to reach back through the entity index.
        const interceptPos = { x: target.pos.x, z: target.pos.z };
        if (Number.isFinite(target.pos.y)) interceptPos.y = target.pos.y;
        const tv = target.vel;
        const interceptDir = tv && Number.isFinite(tv.x) && Number.isFinite(tv.z)
          ? { x: tv.x, z: tv.z } : undefined;
        target.alive = false;
        this.bus.emit('pds:intercept', {
          schemaVersion: 1,
          shipId: e.id,
          projectileId: target.id,
          missile: !!(target.data && target.data.kind === 'missile'),
          radius: ch.radius,
          source: ch.source,
          weaponId: ch.weaponId || null,
          tick: state.tick,
          pos: interceptPos,
          dir: interceptDir,
        });
      }
    }
    state.countermeasureRuntime = state.countermeasureRuntime || {};
    state.countermeasureRuntime.diagnostics = this._diag;
    state.countermeasureRuntime.quietLatched = false;
  },

  // Attempt to deploy the countermeasure on ship e. Emits countermeasure:denied and returns false
  // if no module equipped or on cooldown (never a silent drop). On success: breaks attacker locks,
  // spawns the timed effect, starts the cooldown, emits a bus event for VFX.
  _tryDeploy(e) {
    const eq = equippedCountermeasure(e.data && e.data.fittings);
    if (!eq) {
      this._denyDeploy(e, null, 'no_module', 0);
      return false;
    }
    const cm = ensureCm(e);
    const cfg = eq.cm;
    const stock = liveCountermeasureStock(cm, cfg);
    // Empty is its own refusal: no success cue, no buoy, and the count stays empty.
    if (stock != null && !(stock >= 1)) {
      this._denyDeploy(e, cfg.kind, 'empty', 0);
      return false;
    }
    if (cm.cooldownT > 0) {
      this._denyDeploy(e, cfg.kind, 'cooldown', cm.cooldownT);
      return false; // not ready
    }
    // Chaff and ECM answer a live seeker in the air — the thing the lineage anchors on.
    // A building lock with nothing flying is refused as no_lock (a deploy there answered
    // nothing); a decoy buoy is bait you place before anyone fires, so it is not this refusal.
    if (cfg.kind !== 'decoy') {
      ensureCountermeasureRuntime(this);
      if (!this._missileThreat(e, this.state)) {
        this._denyDeploy(e, cfg.kind, 'no_lock', 0);
        return false;
      }
    }

    if (stock != null) cm.stock = stock - 1;

    // One deploy answers one eligible lineage. A building lock with nothing in the air,
    // and every other shooter who already has a missile, keep their solutions. The answer may
    // be a round whose lock the launch already spent — the deploy still diverts that missile;
    // `brokenLockShipId` only ever names a lock that was actually there and got broken.
    const breakPct = cfg.lockBreakPct != null ? cfg.lockBreakPct : 1.0;
    const answered = breakOneLockLineage(this.state, e, breakPct);
    const brokenLockShipId = answered && answered.brokeLock ? answered.lineage.shooterId : null;

    // Spawn the timed effect. Chaff and the decoy buoy create a point seekers divert to (not a
    // live entity — weapons._steerHoming homes on divertPos); the decoy's point is the buoy and
    // it keeps re-baiting for its whole duration. Dropped while boosting, the buoy body copies
    // the hull velocity and the point rides that line. ECM just marks the effect active (the
    // per-tick loop jams missiles in radius).
    const hasDecoyPoint = cfg.kind === 'chaff' || cfg.kind === 'decoy';
    const decoyId = hasDecoyPoint ? ('cm_decoy_' + e.id + '_' + Math.floor(this.state.simTime * 1000)) : null;
    const decoy = hasDecoyPoint ? chaffDecoyPoint(e) : null;
    const originX = decoy ? decoy.x : e.pos.x;
    const originZ = decoy ? decoy.z : e.pos.z;
    cm.effect = {
      cfg,
      decoyId,
      originX,
      originZ,
      lineage: answered ? answered.lineage : null,
      body: cfg.kind === 'decoy' ? decoyDropBody(e, { x: originX, z: originZ }) : null,
    };
    cm.effectT = cfg.durationS;
    if (hasDecoyPoint && Number.isFinite(e.pos.y)) cm.effect.originY = e.pos.y;
    cm.cooldownT = cfg.cooldownS;

    // Emit for VFX (chaff puff / ECM shimmer) + audio + a HUD cue.
    this._cmQuiet = null;
    this.bus.emit('countermeasure:deployed', {
      shipId: e.id, kind: cfg.kind, x: e.pos.x, z: e.pos.z,
      // A released diversion stays at launch height even if the next frame has climbed.
      y: Number.isFinite(e.pos.y) ? e.pos.y : 0,
      radius: cfg.radius, durationS: cfg.durationS, decoyId,
      brokenLockShipId,
    });
    this.bus.emit('audio:cue', { id: CM_KIND_AUDIO[cfg.kind] || 'cm_chaff' });
    if (e.id === this.state.playerId) {
      this.bus.emit('toast', { text: CM_KIND_WORD[cfg.kind] || 'Countermeasure deployed', kind: 'info', ttl: 2 });
    }
    return true;
  },

  // A refused deploy is a beat the player must hear, never a silent `return false`: the sim event
  // names the reason (cooldown, empty, no_lock, or no_module) for any listener, and the
  // player additionally gets the one-voice alert + shared deny cue — the same channels the
  // weapons vent / mining vent refusals use. AI auto-deploy gates on fittings + cooldown before
  // calling _tryDeploy, so in practice only the player lands in the denied branches.
  _denyDeploy(e, kind, reason, readyIn) {
    this.bus.emit('countermeasure:denied', {
      schemaVersion: 1,
      shipId: e.id,
      kind: kind || null,
      reason,
      readyIn: Math.max(0, Number(readyIn) || 0),
      tick: this.state.tick,
    });
    if (e.id !== this.state.playerId) return;
    const ready = Math.ceil(Math.max(0, Number(readyIn) || 0));
    const text = reason === 'cooldown'
      ? `COUNTERMEASURE RECHARGING ${ready}s`
      : reason === 'empty'
        ? 'COUNTERMEASURES EMPTY'
        : reason === 'no_lock'
          ? 'NO INCOMING LOCK'
          : 'NO COUNTERMEASURE FITTED';
    this.bus.emit('alert', {
      key: 'cm-denied',
      sev: 'warn',
      text,
      ttl: 1.6,
    });
    this.bus.emit('audio:cue', { id: 'ui_deny' });
  },

  // Cheap live-seeker check for BOTH deploy gates (player accept + AI auto-deploy pre-gate):
  // is any live missile targeting this ship inside the threat radius? A bare building lock is
  // not a threat — a deploy's lineage anchors on the round in the air (selectLockLineage), so
  // accepting on lock progress alone spent stock + cooldown on a puff that answered nothing.
  // The honest refusal for that case is the 'no_lock' deny.
  _missileThreat(e, state) {
    const projectiles = projectilesNear(state, e.pos, 900, this._projectileScratch);
    if (projectiles === this._projectileScratch) this._diag.threatSpatialQueries++;
    this._diag.projectileCandidates += projectiles.length;
    for (const p of projectiles) {
      if (p.type !== 'projectile' || !p.alive) continue;
      const d = p.data;
      if (d && d.kind === 'missile' && d.targetId === e.id) {
        // Close enough to matter? Deploy if within 2× a rough missile travel band.
        if (distanceSquared3D(p.pos, e.pos) < 900 * 900) return true;
      }
    }
    return false;
  },
};

function inboundMissiles(state, targetId) {
  const owned = new Set();
  const ownedList = [];
  const loose = [];
  const list = (state.entityIndex && state.entityIndex.projectiles) || state.entityList || [];
  for (const p of list) {
    if (!p || p.type !== 'projectile' || !p.alive) continue;
    const d = p.data;
    if (!d || d.kind !== 'missile' || d.targetId !== targetId) continue;
    const owner = d.ownerId != null ? d.ownerId : p.ownerId;
    if (owner != null) { owned.add(owner); ownedList.push(p); }
    else loose.push(p);
  }
  return { owned, ownedList, loose };
}

function lockObservationCurrent(shooter, target) {
  const contacts = shooter && shooter.data && shooter.data.perceptionContacts;
  if (!Array.isArray(contacts)) return true;
  let contact = null;
  for (const row of contacts) {
    if (row && row.id === target.id && row.kind !== 'lock') { contact = row; break; }
  }
  if (!contact) return false;
  if (contact.visible === false) return false;
  if (Number.isFinite(contact.ageTicks) && contact.ageTicks > 0) return false;
  if (contact.targetGeneration != null && contact.targetGeneration !== targetIdentityGeneration(target)) return false;
  return true;
}

/** Highest lock progress, then lowest shooter id. A live missile is required. */
export function selectLockLineage(state, deployer) {
  if (!state || !deployer) return null;
  const inbound = inboundMissiles(state, deployer.id);
  if (inbound.owned.size === 0 && inbound.loose.length === 0) return null;
  let best = null;
  for (const other of countermeasureShipCandidates(state)) {
    if (!other || other.type !== 'ship' || !other.alive || other.id === deployer.id) continue;
    const ownsRound = inbound.owned.has(other.id);
    if (!ownsRound && inbound.loose.length === 0) continue;
    const oc = other.data && other.data.combat;
    if (!oc || oc.lockTarget !== deployer.id || !((oc.lockProgress || 0) > 0)) continue;
    if (!lockObservationCurrent(other, deployer)) continue;
    const lineage = {
      shooterId: other.id,
      targetId: deployer.id,
      generation: oc.lockGeneration | 0,
      targetGeneration: oc.lockTargetGeneration != null
        ? oc.lockTargetGeneration
        : targetIdentityGeneration(deployer),
      progress: oc.lockProgress || 0,
      missileId: ownsRound ? null : inbound.loose[0].id,
    };
    if (!best
      || lineage.progress > best.progress
      || (lineage.progress === best.progress && String(lineage.shooterId) < String(best.shooterId))) {
      best = lineage;
    }
  }
  if (best) return best;
  // THE ROUND IS THE LINEAGE. weapons.js consumes the shooter's lock the moment a missile
  // leaves the tube ("each missile needs a fresh lock"), and a dead shooter holds nothing at
  // all — yet the live round still names its owner, its lock generation and the target
  // generation it was fired at. With no live-lock shooter selectable, a deploy used to spend
  // itself as pure theater: the puff fired, the cooldown ran, and the answering state matched
  // nothing, so the missile that triggered it flew straight through the countermeasure.
  // Anchor the lineage on the live round itself — the same construction the loose-round branch
  // always used, extended to owned rounds.
  // Code-unit ordering, not localeCompare: the anchor pick is a determinism-sensitive sim
  // choice and must not drift with the host's ICU locale (the held-lock tiebreak above is
  // already a plain string <).
  const anchor = inbound.loose.concat(inbound.ownedList)
    .sort((a, b) => {
      const x = String(a.id), y = String(b.id);
      return x < y ? -1 : x > y ? 1 : 0;
    })[0];
  if (!anchor) return null;
  const data = anchor.data || {};
  return {
    shooterId: data.ownerId != null ? data.ownerId : anchor.id,
    targetId: deployer.id,
    generation: data.lockGeneration | 0,
    targetGeneration: data.targetGeneration != null ? data.targetGeneration : targetIdentityGeneration(deployer),
    progress: 1,
    missileId: anchor.id,
  };
}

export function missileMatchesLineage(data, lineage, projectile) {
  if (!data || !lineage || data.kind !== 'missile') return false;
  if (data.targetId !== lineage.targetId) return false;
  const owner = data.ownerId != null ? data.ownerId : (projectile && projectile.ownerId != null ? projectile.ownerId : null);
  const claimedLoose = lineage.missileId != null && projectile && projectile.id === lineage.missileId;
  if (!claimedLoose && (owner == null || owner !== lineage.shooterId)) return false;
  if (data.lockGeneration != null && (data.lockGeneration | 0) !== (lineage.generation | 0)) return false;
  if (data.targetGeneration != null && lineage.targetGeneration != null
    && data.targetGeneration !== lineage.targetGeneration) return false;
  return true;
}

/**
 * Answers ONE lineage: breaks the shooter's lock when one is there to break, and always
 * returns the selected lineage so the deploy's timed effect can answer the round in the air.
 * `brokeLock` is false when the lineage was anchored on the round itself (the launch already
 * consumed the shooter's lock, or the shooter is dead) — the deploy still diverts the missile;
 * it just does not claim a broken lock it did not break.
 */
function breakOneLockLineage(state, deployer, breakPct) {
  const lineage = selectLockLineage(state, deployer);
  if (!lineage) return null;
  for (const other of countermeasureShipCandidates(state)) {
    if (!other || other.id !== lineage.shooterId) continue;
    const oc = other.data && other.data.combat;
    if (!other.alive || !oc || oc.lockTarget !== deployer.id) return { lineage, brokeLock: false };
    // (The old `oc.lockBroken` receipt write lived here — repo-wide grep found no reader, so
    // the break is carried entirely by the progress/suppression/perception mutations below.)
    oc.lockTargetGeneration = lineage.targetGeneration;
    const nextProgress = Math.max(0, (oc.lockProgress || 0) * (1 - breakPct));
    if (nextProgress <= 0) {
      suppressBrokenLock(oc, deployer.id, state && state.simTime);
      oc.lockTargetGeneration = lineage.targetGeneration;
    } else {
      oc.lockProgress = nextProgress;
    }
    if (Array.isArray(other.data.perceptionContacts)) {
      other.data.perceptionContacts = suppressDefeatedLock(other.data.perceptionContacts, lineage);
    }
    return { lineage, brokeLock: true };
  }
  return { lineage, brokeLock: false };
}

function projectilesNear(state, pos, radius, out) {
  return queryNearbyEntities(state, pos, radius, out,
    (state.entityIndex && state.entityIndex.projectiles) || state.entityList);
}

// The servo's shot choice, deterministic by construction: nearest missile wins outright, else
// nearest hostile projectile inside the ring, ties broken by scan order (the spatial index's
// stable order). Own-side rounds and the servo owner's own shots are never intercepted. The
// radius check is restated here so the choice stays correct even on a fallback (unhashed) scan.
function nearestInterceptableProjectile(projectiles, ship, radius, arcRad = Math.PI * 2) {
  let bestMissile = null;
  let bestMissileD2 = Infinity;
  let bestOther = null;
  let bestOtherD2 = Infinity;
  const r2 = radius * radius;
  for (const p of projectiles) {
    if (p.type !== 'projectile' || !p.alive) continue;
    if (p.ownerId != null && p.ownerId === ship.id) continue;
    if (p.team != null && ship.team != null && p.team === ship.team) continue;
    // Eligibility precedes priority: a nearer rear missile must not mask the forward
    // contact this mount can actually answer. Servo rings keep their full coverage.
    if (!projectileInArc(p, ship, arcRad)) continue;
    const d2 = distanceSquared3D(p.pos, ship.pos);
    if (d2 > r2) continue;
    if (p.data && p.data.kind === 'missile') {
      if (d2 < bestMissileD2) {
        bestMissile = p;
        bestMissileD2 = d2;
      }
    } else if (d2 < bestOtherD2) {
      bestOther = p;
      bestOtherD2 = d2;
    }
  }
  return bestMissile || bestOther;
}

function countermeasureShipCandidates(state) {
  const index = state && state.entityIndex;
  if (entityIndexMarked(index) && index.ships) return index.ships;
  return (state && state.entityList) || [];
}

// Restore the real turnRate on every live missile this ship's ECM is or was jamming.
function releaseEcmJams(state, ship) {
  const projectiles = (state.entityIndex && state.entityIndex.projectiles) || state.entityList;
  for (const p of projectiles) {
    if (p.type !== 'projectile' || !p.alive) continue;
    const d = p.data;
    if (d && d._jammedTurnRate != null && d._jammedBy === ship.id) {
      d.turnRate = d._jammedTurnRate;
      delete d._jammedTurnRate; delete d._jammedBy;
    }
  }
}

function resetCountermeasureDiagnostics(diag) {
  if (!diag) return;
  diag.threatSpatialQueries = 0;
  diag.effectSpatialQueries = 0;
  diag.projectileCandidates = 0;
}

// One chaff cloud per deploy: behind and to starboard of the hull so inbound seekers turn off
// the ship's centerline instead of flying through it toward a point sitting on the nose.
const CHAFF_DECOY_BACK = 70;
const CHAFF_DECOY_SIDE = 90;

export function chaffDecoyPoint(e) {
  const rot = Number.isFinite(e && e.rot) ? e.rot : 0;
  const px = e && e.pos && Number.isFinite(e.pos.x) ? e.pos.x : 0;
  const pz = e && e.pos && Number.isFinite(e.pos.z) ? e.pos.z : 0;
  const back = rot + Math.PI;
  const side = rot + Math.PI * 0.5;
  return {
    x: px + Math.cos(back) * CHAFF_DECOY_BACK + Math.cos(side) * CHAFF_DECOY_SIDE,
    z: pz + Math.sin(back) * CHAFF_DECOY_BACK + Math.sin(side) * CHAFF_DECOY_SIDE,
  };
}

// Keep planar receipts planar, but preserve an explicit zero on a release at deck height.
function diversionPoint(effect) {
  const point = { x: effect.originX, z: effect.originZ };
  if (Number.isFinite(effect.originY)) point.y = effect.originY;
  return point;
}

// The numbers are copied. The ship's later braking must not drag the buoy back.
function decoyDropBody(ship, point) {
  const boosting = !!(ship && ship.flags && ship.flags.boosting);
  const vel = boosting && ship.vel;
  return {
    x: point.x,
    z: point.z,
    vel: {
      x: vel && Number.isFinite(vel.x) ? vel.x : 0,
      z: vel && Number.isFinite(vel.z) ? vel.z : 0,
    },
  };
}

function stepDecoyBody(effect, dt) {
  const body = effect && effect.body;
  if (!body || !body.vel) return;
  const vx = Number.isFinite(body.vel.x) ? body.vel.x : 0;
  const vz = Number.isFinite(body.vel.z) ? body.vel.z : 0;
  body.x += vx * dt;
  body.z += vz * dt;
  effect.originX = body.x;
  effect.originZ = body.z;
}

/**
 * Read-only presentation seam (the countermeasure must not be a silent keypress): the live
 * readiness of the countermeasure fitted on `entity` — runtime timers plus the module config
 * they tick against — or null when nothing is fitted. UI reads this each overlay tick; the sim
 * stays the single writer of e.data.cm.
 */
export function countermeasureReadiness(entity) {
  const data = entity && entity.data;
  const eq = equippedCountermeasure(data && data.fittings);
  if (!eq) return null;
  const cm = data.cm;
  return {
    kind: eq.cm.kind,
    cooldownT: cm ? Math.max(0, Number(cm.cooldownT) || 0) : 0,
    cooldownS: Number(eq.cm.cooldownS) || 0,
    effectT: cm ? Math.max(0, Number(cm.effectT) || 0) : 0,
    durationS: Number(eq.cm.durationS) || 0,
  };
}

/**
 * True when a lock warning should name the countermeasure key for this hull.
 * Only a decoy buoy qualifies. A finite magazine must still hold a buoy —
 * empty is the NXI-045 refusal, and naming a key the press would reject is a lie.
 * Unset stock is the cooldown dispenser (the catalog buoy): aboard, not empty.
 * Read-only: does not copy a fitting count onto the runtime.
 */
export function decoyAnswersLock(entity) {
  const data = entity && entity.data;
  const eq = equippedCountermeasure(data && data.fittings);
  if (!eq || !eq.cm || eq.cm.kind !== 'decoy') return false;
  const cm = data.cm;
  if (cm && Number.isFinite(cm.stock)) return cm.stock >= 1;
  if (Number.isFinite(eq.cm.stock)) return eq.cm.stock >= 1;
  return true;
}

function ensureCountermeasureRuntime(host) {
  if (!host._projectileScratch) host._projectileScratch = [];
  if (!host._diag) {
    host._diag = {
      threatSpatialQueries: 0,
      effectSpatialQueries: 0,
      projectileCandidates: 0,
    };
  }
}
