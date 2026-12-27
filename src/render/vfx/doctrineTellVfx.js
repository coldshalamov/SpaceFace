import { TABLE_HEARING_FAR_WU, tableDoctrineTellCueWu, tableVfxDrawWuFromState } from '../tabletopPolicy.js';
import { doctrineDangerTellEnds, doctrineTellPresentationTick, isDoctrineDangerTellEnd, isRequiredDoctrineDangerTell } from '../../runtime/requiredCombatOutcomes.js';
import { drawnBody } from '../frameView.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { modelTruthShotOrigin } from '../../data/modelTruth.js';
import { attackTellTransition } from '../../presentation/combatChoreography.js';
import { telegraphAdmissionPriority } from '../../presentation/telegraphPriority.js';
import { wrapAngleAtan2 } from '../../core/math.js';

const _enemyDrawn = { pos: { x: 0, z: 0 } };
const _targetDrawn = { pos: { x: 0, z: 0 } };
const _playerDrawn = { pos: { x: 0, z: 0 } };
const _mark = { x: 0, z: 0, heading: 0, r: 8, vx: 0, vz: 0 };

// The kit (powerFx) already lights the loaded part of these hulls. This module adds the authored
// path for them, and only when the sim published one.
const KIT_LIT_KINDS = new Set(['engine_flare', 'attach_spool', 'weapon_charge', 'prow_lamps', 'dish_glow', 'pack_call', 'wake_mines']);
// Aim has to move this far before a tracking path is redrawn somewhere else.
const AIM_STEP_RAD = 0.02;
// A dart is its own warhead: its lane reaches its mark, within the length of a fuse run.
const FUSE_LANE_MIN_WU = 60;
const FUSE_LANE_MAX_WU = 280;
const WITHDRAWN = '#8aa0b4';

const sameLife = (held, stated) => held == null || stated == null || held === stated;
const flashReduced = (settings) => resolveVfxAccessibilityProfile(settings).id.includes('flash');

function cuePoint(x, z, y) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return Number.isFinite(y) ? { x, y, z } : { x, z };
}

// The cue's body at the pose it is drawn at this frame (frame record presented()), or null when
// the id no longer names the life the cue was written for. The scratch is overwritten per call.
function cueActor(owner, id, generation, legacyEntity, scratch) {
  const body = drawnBody(owner.state, id, scratch, generation);
  if (!body || body.alive === false) return null;
  if (generation != null) return body.occupantGeneration === generation ? body : null;
  return owner._ent(id) === legacyEntity ? body : null;
}

function hasPublishedLine(line) {
  return !!line && Number.isFinite(line.origin?.x) && Number.isFinite(line.origin?.z)
    && Number.isFinite(line.heading) && line.range > 0 && line.halfWidth > 0;
}

/**
 * The path a wind-up may draw. `follow` says what moves it:
 *   'nose'    tracking: it swings with the hull until the attack commits
 *   'bearing' committed: the bearing is frozen and only the muzzle end rides the hull
 *   'fixed'   committed to a strip of space: nothing moves it
 *   'fuse'    the hull is the weapon, so the path is the hull's own nose
 * Null when the sim published no strike geometry: a tell never invents a path to the pilot.
 */
function declaredPath(p, body, sourcePoint, targetPoint, radius, playerId) {
  const line = p.attackLine;
  if (hasPublishedLine(line)) {
    const bearing = p.aimCommit?.bearing;
    const follow = Number.isFinite(bearing) ? 'bearing'
      : p.phase === 'engine_flare' || p.phase === 'charge_cue' ? 'nose' : 'fixed';
    return {
      follow, x: line.origin.x, z: line.origin.z, range: line.range, halfWidth: line.halfWidth,
      heading: follow === 'bearing' ? bearing : line.heading, to: { x: 0, z: 0 },
    };
  }
  if (p.kind !== 'detonator_fuse' || p.targetId !== playerId || !sourcePoint || !targetPoint) return null;
  const heading = Number.isFinite(body?.rot) ? body.rot
    : Number.isFinite(p.sourceRotation) ? p.sourceRotation
      : Math.atan2(targetPoint.z - sourcePoint.z, targetPoint.x - sourcePoint.x);
  return {
    follow: 'fuse', x: sourcePoint.x, z: sourcePoint.z, range: FUSE_LANE_MIN_WU,
    halfWidth: radius, heading, to: { x: 0, z: 0 },
  };
}

function placePath(slot, body, targetPos) {
  const path = slot.path;
  if (!path) return;
  if (path.follow !== 'fixed') {
    const pos = body?.pos || slot.sourcePoint;
    if (pos) { path.x = pos.x; path.z = pos.z; }
    if (path.follow !== 'bearing' && Number.isFinite(body?.rot)
      && Math.abs(wrapAngleAtan2(body.rot - path.heading)) > AIM_STEP_RAD) path.heading = body.rot;
    if (path.follow === 'fuse' && !slot.launched && targetPos) {
      path.range = Math.max(FUSE_LANE_MIN_WU, Math.min(FUSE_LANE_MAX_WU,
        Math.hypot(targetPos.x - path.x, targetPos.z - path.z)));
    }
  }
  path.to.x = path.x + Math.cos(path.heading) * path.range;
  path.to.z = path.z + Math.sin(path.heading) * path.range;
}

/** The kit tell drawn for the same wind-up, or null. Wasp, Line and exact fuses own their own ends. */
function kitTellFor(owner, entityId, generation) {
  const tell = owner._powerFx?.tells?.get?.(entityId);
  return tell && !tell.wasp && !tell.lineFuse && !tell.exact && sameLife(tell.generation, generation)
    ? tell : null;
}

// One wind-up, one path: the kit's floor lane aims along this path instead of at the live pilot.
function shareKitPath(owner, slot) {
  const tell = slot.path && kitTellFor(owner, slot.entityId, slot.sourceGeneration);
  if (tell && tell.phase === slot.phase) tell.line = slot.path;
}

function retire(owner, slot) {
  slot.alive = false;
  slot.startTick = null;
  slot.deadlineTick = null;
  owner._doctrineTellActive = Math.max(0, (owner._doctrineTellActive || 0) - 1);
}

/** 0..1 load of the weapon over its real warning. Reduced motion steps through thirds. */
function tellLoad(slot) {
  if (slot.launched) return 1;
  const load = Math.max(0, Math.min(1, slot.progress || 0));
  return slot.still ? Math.floor(load * 3) / 3 : load;
}

/** Whether the hull mark shows at this load: the Dart's cap blinks once then burns solid,
 *  the Reaver's mast strobes three times, everything else holds. Held (steady) never pulses. */
export function tellMarkLit(telegraphKind, load, steady) {
  if (steady) return true;
  if (telegraphKind === 'detonator_fuse') return load < 0.375 || load >= 0.75;
  if (telegraphKind === 'pack_call') return (load * 3) % 1 < 0.4;
  return true;
}

/** Whether the Jackal's k-th mine lamp (0, 1, 2 astern) shows at this load. */
export function mineLampLit(k, load, steady) {
  return load >= k / 3 && (steady || (load * 2.4) % 1 < 0.5);
}

/** The part the attack leaves from: the model's own gun socket, else the hull edge that carries it. */
function markPose(slot, body) {
  const pos = body?.pos || slot.sourcePoint;
  const r = body?.radius || slot.sourceRadius || 8;
  const heading = Number.isFinite(body?.rot) ? body.rot : slot.path?.heading ?? 0;
  const kind = slot.telegraphKind;
  // Mines leave by the stern and a call for help has no muzzle. A dart's warhead is its nose.
  const reach = kind === 'wake_mines' ? -r : kind === 'pack_call' ? 0 : r;
  const socket = reach === r && kind !== 'detonator_fuse' && body ? modelTruthShotOrigin(body, null) : null;
  _mark.x = socket ? socket.x : pos.x + Math.cos(heading) * reach;
  // Model-truth rotates the offset into world XZ but leaves Y hull-relative.
  _mark.y = (pos.y ?? 0) + (socket?.y ?? 0);
  _mark.vy = body?.vel?.y ?? 0;
  _mark.z = socket ? socket.z : pos.z + Math.sin(heading) * reach;
  _mark.heading = reach < 0 ? heading + Math.PI : heading;
  _mark.r = r;
  _mark.vx = Number.isFinite(body?.vel?.x) ? body.vel.x : 0;
  _mark.vz = Number.isFinite(body?.vel?.z) ? body.vel.z : 0;
  return _mark;
}

/** Where the drawn path starts: level with the muzzle, on the path's own centre line. */
function pathStart(path, mark) {
  const ux = Math.cos(path.heading), uz = Math.sin(path.heading);
  const along = Math.max(0, Math.min(path.range * 0.5, (mark.x - path.x) * ux + (mark.z - path.z) * uz));
  return { x: path.x + ux * along, z: path.z + uz * along };
}

/** A wind-up that will not fire: the jaws spring open and the path draws back to the hull, once. */
function relaxTell(owner, slot) {
  if (!owner._scene) return;
  const body = cueActor(owner, slot.entityId, slot.sourceGeneration, slot.sourceEntity, _enemyDrawn);
  if (!body || !owner._doctrineTellOnScreen(body)) return;
  const mark = markPose(slot, body);
  owner._c0.set(WITHDRAWN);
  owner._c1.set(WITHDRAWN);
  const px = -Math.sin(mark.heading), pz = Math.cos(mark.heading);
  const gap = mark.r * (slot.still ? 0.9 : 0.3);
  const open = slot.still ? 0 : mark.r * 2;
  for (let side = -1; side <= 1; side += 2) {
    owner._spawnParticle(
      mark.x + px * gap * side, mark.z + pz * gap * side,
      mark.vx + px * open * side, mark.vz + pz * open * side,
      0.32, 1.8, 0.6, owner._c0, owner._c1, 0, mark.y, mark.vy, mark.heading + side * 0.6, mark.r * 0.7, 0.8,
    );
  }
  const path = slot.path;
  if (!path || slot.still) return;
  const from = pathStart(path, mark);
  const ux = Math.cos(path.heading), uz = Math.sin(path.heading);
  const reach = Math.hypot(path.to.x - from.x, path.to.z - from.z) * 0.5;
  for (let side = -1; side <= 1; side += 2) {
    owner._spawnParticle(
      from.x + ux * reach - uz * path.halfWidth * side, from.z + uz * reach + ux * path.halfWidth * side,
      mark.vx - ux * reach / 0.32, mark.vz - uz * reach / 0.32,
      0.32, 1.6, 0.4, owner._c0, owner._c1, 0, 0, 0, path.heading, reach * 0.4, 0.8,
    );
  }
}

/** Apply one doctrine phase receipt to the wind-up it belongs to, in both tell owners. */
function settleTells(owner, p) {
  if (p?.entityId == null) return;
  const kit = kitTellFor(owner, p.entityId, p.sourceGeneration);
  if (kit) {
    const next = attackTellTransition(kit.phase, p);
    // A dart stays lit to contact: its hull is the shot.
    if (next === 'cancel' || (next === 'release' && kit.job !== 'burst')) owner._powerFx.tells.delete(p.entityId);
  }
  for (const slot of owner._doctrineTells || []) {
    if (!slot.alive || slot.entityId !== p.entityId || !sameLife(slot.sourceGeneration, p.sourceGeneration)) continue;
    if (slot.doctrineId && p.doctrineId && slot.doctrineId !== p.doctrineId) continue;
    if (Number.isInteger(p.tick) && slot.startTick != null && p.tick < slot.startTick) continue;
    const next = attackTellTransition(slot.phase, p);
    if (next === 'hold') continue;
    if (next === 'cancel') {
      // A required fuse ends only on its own exact receipt, handled by the caller.
      if (slot.dangerTell) continue;
      relaxTell(owner, slot);
      retire(owner, slot);
    } else if (next === 'release' && slot.telegraphKind !== 'detonator_fuse') {
      retire(owner, slot); // the shot is in the air: it is the warning now
    } else {
      slot.launched = true;
      if (slot.path?.follow === 'nose') {
        slot.path.follow = 'bearing';
        if (hasPublishedLine(p.attackLine)) slot.path.heading = p.attackLine.heading;
      }
    }
  }
}

// Doctrine tell presentation methods run on the owning VFX instance. Pool allocation, event
// registration, and update scheduling remain in vfx.js.
export function createDoctrineTellMethods({
  DOCTRINE_TELL_KIND,
  DOCTRINE_TELL_MIN_LIFE,
  DOCTRINE_TELL_POOL,
  DOCTRINE_TELL_PULSE,
  SPR_FLASH,
  SPR_PUFF,
}) {
  return {
    // AI telegraph / flee / formation break markers (spec2/02 §3 + M1 doctrine tells).
    // Doctrine telegraphs are enemy-linked (or truthful offscreen direction) and sustain for the
    // full pre-consequence window (default ≥30 sim ticks). Sim owns the hold-fire gate; VFX only
    // presents — never writes sim state, never uses wall-clock for lifetime.
    // Lifetime: state.tick / startTick / deadlineTick so pause/tab render frames cannot burn the window.
    _onAiTelegraph(p) {
      const exact = isRequiredDoctrineDangerTell(p, this.state?.playerId);
      if (exact && doctrineTellPresentationTick(this.state, p) > p.tick + p.durationTicks) return;
      this._emitJuiceCue('ai.telegraph', exact ? { ...p, pos: cuePoint(p.targetX, p.targetZ) } : p, 1);
      if (!this._scene) return;
      if (p && KIT_LIT_KINDS.has(p.kind) && !hasPublishedLine(p.attackLine)) return;
      this._beginDoctrineTell(p || {});
    },

    _onDoctrineTellPhase(p) {
      // Screen-post hold (backbeat choir): only events carrying screenPost reach PowerFx;
      // wind-up phases never do. Fall through afterwards so any danger-tell end still cleans up.
      if (p?.screenPost) this._powerFx?.screenPhase?.(p, this.state);
      if (p?.waspWing != null) return this._powerFx?.endDoctrineTell(p);
      if (isDoctrineDangerTellEnd(p, this.state?.playerId)) {
        this._powerFx?.endDoctrineTell(p);
        for (const slot of this._doctrineTells || []) {
          if (slot.alive && slot.dangerTell && doctrineDangerTellEnds(slot.dangerTell, p)) {
            relaxTell(this, slot);
            retire(this, slot);
          }
        }
      }
      settleTells(this, p);
    },

    _classifyDoctrineTell(p) {
      const kind = String((p && p.kind) || '');
      const doctrineId = String((p && p.doctrineId) || '');
      if (kind === 'engine_flare' || doctrineId === 'interceptor_flyby') return DOCTRINE_TELL_KIND.FLYBY;
      if (kind === 'attach_spool' || doctrineId === 'tether_control_raider') return DOCTRINE_TELL_KIND.TETHER;
      if (kind === 'weapon_charge' || doctrineId === 'ranged_disengager') return DOCTRINE_TELL_KIND.CHARGE;
      if (kind === 'detonator_fuse' || doctrineId === 'detonator_run') return DOCTRINE_TELL_KIND.DETONATOR;
      if (kind === 'pack_call' || doctrineId === 'pack_call') return DOCTRINE_TELL_KIND.PACK_CALL;
      return DOCTRINE_TELL_KIND.GENERIC;
    },

    _doctrineTellStyle(tellKind, reduced) {
      // Locked palette tokens (spec2/00 §3). Reduced motion/flash keeps the jaws, the path and its
      // leading edge, at lower peak opacity and with no event lights.
      if (tellKind === DOCTRINE_TELL_KIND.FLYBY) {
        return {
          color0: '#ff5c5c', color1: '#ffb35c', light: '#ff7040',
          coreOp: reduced ? 0.55 : 0.78, markOp: reduced ? 0.48 : 0.62,
          linkOp: reduced ? 0.42 : 0.55, useLight: !reduced,
        };
      }
      if (tellKind === DOCTRINE_TELL_KIND.TETHER) {
        return {
          color0: '#39d0ff', color1: '#d7e6ff', light: '#5fd7ff',
          coreOp: reduced ? 0.52 : 0.72, markOp: reduced ? 0.46 : 0.58,
          linkOp: reduced ? 0.40 : 0.55, useLight: !reduced,
        };
      }
      if (tellKind === DOCTRINE_TELL_KIND.CHARGE) {
        return {
          color0: '#ffb35c', color1: '#ffffff', light: '#ffcc66',
          coreOp: reduced ? 0.55 : 0.80, markOp: reduced ? 0.48 : 0.65,
          linkOp: reduced ? 0.42 : 0.58, useLight: !reduced,
        };
      }
      if (tellKind === DOCTRINE_TELL_KIND.PACK_CALL) {
        // Reinforcement call: an amber flare over a crimson core — hot enough to read as danger,
        // distinct from the detonator's saturated red-on-yellow fuse burn.
        return {
          color0: '#ffb35c', color1: '#ff3b1f', light: '#ff8a3c',
          coreOp: reduced ? 0.60 : 0.85, markOp: reduced ? 0.52 : 0.72,
          linkOp: reduced ? 0.40 : 0.55, useLight: !reduced,
        };
      }
      if (tellKind === DOCTRINE_TELL_KIND.DETONATOR) {
        // Fuse-lit kamikaze: a hotter core than the CHARGE tell over a saturated dive lane.
        return {
          color0: '#ff3b1f', color1: '#ffd23c', light: '#ff5030',
          coreOp: reduced ? 0.60 : 0.88, markOp: reduced ? 0.52 : 0.70,
          linkOp: reduced ? 0.48 : 0.68, useLight: !reduced,
        };
      }
      return {
        color0: '#ffcc44', color1: '#ffb35c', light: '#ffcc44',
        coreOp: reduced ? 0.45 : 0.55, markOp: reduced ? 0.40 : 0.55,
        linkOp: reduced ? 0.35 : 0.45, useLight: !reduced,
      };
    },

    _beginDoctrineTell(p) {
      this._wakeVfx?.('doctrineTells');
      const entityId = p.entityId;
      const targetId = p.targetId != null ? p.targetId : (this.state && this.state.playerId);
      const tellKind = this._classifyDoctrineTell(p);
      const exact = isRequiredDoctrineDangerTell(p, this.state?.playerId);
      const durationTicks = exact ? p.durationTicks : Math.max(30, Math.floor(Number(p.durationTicks) || 30));
      // Prefer payload tick, else live sim tick; null → headless age/life fallback only.
      const startTick = Number.isInteger(p.tick) ? p.tick
        : (this.state && Number.isInteger(this.state.tick) ? this.state.tick : null);
      const deadlineTick = startTick != null ? startTick + durationTicks : null;
      const cueTick = exact ? doctrineTellPresentationTick(this.state, p) : this.state?.tick;
      if (deadlineTick != null && cueTick > deadlineTick) return;
      // Frame-dt life is only used when tick is unavailable (headless / no sim clock).
      const life = Math.max(DOCTRINE_TELL_MIN_LIFE, durationTicks / 60);
      const still = motionReducedFromSettings(this.state?.settings);
      const steady = flashReduced(this.state?.settings);
      const reduced = this._isReduced() || still || steady;
      const sourceEntity = this._ent(entityId);
      const targetEntity = this._ent(targetId);
      const sourceGeneration = p.sourceGeneration ?? sourceEntity?.occupantGeneration ?? null;
      const targetGeneration = p.targetGeneration ?? targetEntity?.occupantGeneration ?? null;
      const enemy = cueActor(this, entityId, sourceGeneration, sourceEntity, _enemyDrawn);
      const target = cueActor(this, targetId, targetGeneration, targetEntity, _targetDrawn);
      const sourcePoint = cuePoint(p.sourceX, p.sourceZ, p.sourceY) ?? cuePoint(enemy?.pos?.x, enemy?.pos?.z, enemy?.pos?.y);
      const targetPoint = cuePoint(p.targetX, p.targetZ, p.targetY) ?? cuePoint(target?.pos?.x, target?.pos?.z, target?.pos?.y);
      if (!sourcePoint && !enemy?.pos) return;
      const offscreen = !this._doctrineTellOnScreen(enemy || { pos: sourcePoint });

      const pool = this._doctrineTells;
      // The same cue delivered twice is one attack. Re-link the kit row the repeat rebuilt, or drop
      // it when that attack is already over.
      for (let i = 0; i < pool.length; i++) {
        const held = pool[i];
        if (startTick == null || held.cueTick !== startTick || held.entityId !== entityId
          || held.sourceGeneration !== sourceGeneration || held.phase !== (p.phase || null)
          || held.telegraphKind !== (p.kind || null)) continue;
        if (held.alive) shareKitPath(this, held);
        else if (kitTellFor(this, entityId, sourceGeneration)?.phase === held.phase) this._powerFx.tells.delete(entityId);
        return;
      }

      // Prefer a slot already tracking this entity; else a free one; else the least dangerous
      // resident, soonest to end. A nuisance never takes the slot of a deadlier attack.
      const rank = telegraphAdmissionPriority({ kind: p.kind, onPlayer: targetId === this.state?.playerId });
      let slot = null;
      for (let i = 0; i < pool.length; i++) {
        if (pool[i].alive && pool[i].entityId === entityId && pool[i].sourceGeneration === sourceGeneration
          && (sourceGeneration != null || pool[i].sourceEntity === sourceEntity)) { slot = pool[i]; break; }
      }
      if (!slot) {
        for (let i = 0; i < pool.length; i++) {
          if (!pool[i].alive) { slot = pool[i]; break; }
        }
      }
      if (!slot) {
        const remaining = (row) => (row.deadlineTick != null && Number.isInteger(this.state?.tick)
          ? row.deadlineTick - this.state.tick
          : row.life - row.age);
        slot = pool[0];
        for (let i = 1; i < pool.length; i++) {
          const row = pool[i];
          if (row.rank < slot.rank || (row.rank === slot.rank && remaining(row) < remaining(slot))) slot = row;
        }
        if (slot.rank > rank) return;
      }

      const wasAlive = slot.alive;
      slot.alive = true;
      slot.age = 0;
      slot.life = life;
      slot.pulse = 0;
      slot.entityId = entityId;
      slot.targetId = targetId;
      slot.sourceGeneration = sourceGeneration;
      slot.targetGeneration = targetGeneration;
      slot.sourceEntity = sourceGeneration == null ? sourceEntity : null;
      slot.targetEntity = targetGeneration == null ? targetEntity : null;
      slot.sourcePoint = sourcePoint;
      slot.targetPoint = targetPoint;
      slot.sourceRadius = p.sourceRadius ?? enemy?.radius ?? 8;
      slot.dangerTell = exact ? p : null;
      slot.kind = tellKind;
      slot.doctrineId = p.doctrineId || null;
      slot.telegraphKind = p.kind || null;
      slot.phase = p.phase || null;
      slot.rank = rank;
      slot.kitLit = KIT_LIT_KINDS.has(p.kind);
      slot.launched = false;
      slot.seen = !!enemy;
      slot.durationTicks = durationTicks;
      slot.cueTick = startTick;
      slot.startTick = startTick;
      slot.deadlineTick = deadlineTick;
      slot.progress = startTick != null && Number.isInteger(cueTick) ? (cueTick - startTick) / durationTicks : 0;
      slot.offscreen = offscreen;
      slot.reduced = reduced;
      slot.still = still;
      slot.steady = steady;
      slot.path = declaredPath(p, enemy, sourcePoint, targetPoint, slot.sourceRadius, this.state?.playerId);
      placePath(slot, enemy, targetPoint);
      shareKitPath(this, slot);
      if (!wasAlive) this._doctrineTellActive = Math.min(DOCTRINE_TELL_POOL, (this._doctrineTellActive || 0) + 1);
      this._doctrineTellStarts = (this._doctrineTellStarts || 0) + 1;
      this._lastDoctrineTell = {
        kind: tellKind,
        telegraphKind: slot.telegraphKind,
        doctrineId: slot.doctrineId,
        entityId,
        targetId,
        durationTicks,
        life,
        startTick,
        deadlineTick,
        offscreen,
        reduced,
        tick: startTick,
      };

      this._spawnDoctrineTellPulse(slot, true);
    },

    _doctrineTellOnScreen(entity) {
      if (!entity || !entity.pos) return false;
      const camera = this.state && this.state.render && this.state.render.camera;
      const canProject = !!(
        camera
        && camera.isCamera
        && camera.projectionMatrix
        && typeof camera.updateMatrixWorld === 'function'
      );
      if (!canProject) {
        // Headless / no projectable camera: treat as on-screen if inside the live table.
        const pp = this._playerPos();
        const d = Math.hypot((entity.pos.x || 0) - (pp.x || 0), (entity.pos.z || 0) - (pp.z || 0));
        const tableWu = tableVfxDrawWuFromState(this.state);
        const limit = Number.isFinite(tableWu) && tableWu > 0 ? tableWu : TABLE_HEARING_FAR_WU;
        return d < limit;
      }
      const scratch = this._doctrineTellScreenScratch || this._trailScreenScratch;
      const local = this._toLocalXZ(
        Number.isFinite(entity.pos.x) ? entity.pos.x : 0,
        Number.isFinite(entity.pos.z) ? entity.pos.z : 0,
        this._entityLocalXZ,
      );
      scratch.set(local.x, entity.pos.y ?? 0, local.z);
      scratch.project(camera);
      const pad = 0.12;
      return scratch.x >= -1 - pad && scratch.x <= 1 + pad
        && scratch.y >= -1 - pad && scratch.y <= 1 + pad
        && scratch.z >= -1 && scratch.z <= 1;
    },

    _doctrineTellEndpoints(slot) {
      const enemy = cueActor(this, slot.entityId, slot.sourceGeneration, slot.sourceEntity, _enemyDrawn);
      const target = cueActor(this, slot.targetId, slot.targetGeneration, slot.targetEntity, _targetDrawn);
      const player = drawnBody(this.state, this.state?.playerId, _playerDrawn) || (this.helpers && this.helpers.player
        ? this.helpers.player()
        : this._ent(this.state?.playerId));
      const enemyPos = enemy?.pos || slot.sourcePoint;
      const targetPos = target?.pos || slot.targetPoint;
      return { enemy, player, enemyPos, targetPos };
    },

    _spawnDoctrineTellPulse(slot, isStart) {
      if (!this._scene || !slot) return;
      const style = this._doctrineTellStyle(slot.kind, slot.reduced);
      const { enemy, enemyPos, targetPos, player } = this._doctrineTellEndpoints(slot);
      if (!enemyPos) return;
      const onScreen = this._doctrineTellOnScreen(enemy || { pos: enemyPos });
      slot.offscreen = !onScreen;

      // Truthful offscreen directional cue near the player along the real enemy bearing.
      if (!onScreen) {
        if (slot.kitLit) return;
        const origin = (player && player.pos) || targetPos || this._playerPos();
        if (!origin) return;
        const dx = enemyPos.x - origin.x;
        const dz = enemyPos.z - origin.z;
        const dy = (enemyPos.y ?? 0) - (origin.y ?? 0);
        const len = Math.hypot(dx, dy, dz);
        if (!(len > 0) || !Number.isFinite(len)) return;
        const ux = dx / len;
        const uz = dz / len;
        const uy = dy / len;
        const cue = this._doctrineTellOffscreenPoint(origin, ux, uz, uy);
        this._spawnDoctrineTellOffscreenCue(slot, style, cue.x, cue.z, ux, uz, isStart, cue.y, uy);
        return;
      }

      const mark = markPose(slot, enemy);
      this._spawnDoctrineTellEnemyMark(slot, style, mark, isStart);
      const path = slot.path;
      if (!path) return;
      const from = pathStart(path, mark);
      const rides = path.follow === 'fixed' ? 0 : 1;
      this._spawnDoctrineTellLink(slot, style, from.x, from.z, path.to.x, path.to.z, isStart,
        mark.vx * rides, mark.vz * rides);
    },

    // The loaded part: two jaws close on the muzzle as the weapon loads while pressure draws inward.
    _spawnDoctrineTellEnemyMark(slot, style, mark, isStart) {
      const { x, y, z, heading, r, vx, vy, vz } = mark;
      const load = tellLoad(slot);
      const life = slot.reduced ? 0.34 : 0.24;
      if (!slot.kitLit && tellMarkLit(slot.telegraphKind, load, slot.steady || slot.still)) {
        // No rings around enemies (owner 2026-11-23). Reduced flash holds one level, never a pulse.
        const opacity = isStart && !slot.steady ? style.coreOp : style.markOp * 0.8;
        const size = Math.max(3.5, r * (0.6 + 0.6 * load));
        this._spawnSprite(
          SPR_FLASH, x, y + 0.2, z, 0.2, slot.steady ? size : size * 0.6, size,
          opacity, slot.steady ? opacity : 0, isStart && !slot.steady ? style.color1 : style.color0,
          vx, vz, 1.35, heading,
        );
      }
      // The Jackal's kit lights itself, so its three mine lamps ride outside the kit-lit skip:
      // gates open astern, one lamp per third of the load, blinking while they charge.
      if (slot.telegraphKind === 'wake_mines') {
        const lampOpacity = isStart && !slot.steady ? style.coreOp : style.markOp * 0.8;
        for (let k = 0; k < 3; k++) {
          if (!mineLampLit(k, load, slot.steady || slot.still)) continue;
          const reach = r * (0.8 + 0.6 * k);
          this._spawnSprite(
            SPR_FLASH, x + Math.cos(heading) * reach, y + 0.2, z + Math.sin(heading) * reach, 0.2,
            r * 0.3, r * 0.3, lampOpacity, slot.steady ? lampOpacity : 0, style.color1,
            vx, vz, 1.35, heading,
          );
        }
      }
      this._c0.set(style.color1);
      this._c1.set(style.color0);
      const ux = Math.cos(heading), uz = Math.sin(heading);
      const gap = r * (0.8 - 0.62 * load);
      for (let side = -1; side <= 1; side += 2) {
        // Hinged at the hull; the tips meet ahead of the muzzle when the load is complete.
        this._spawnParticle(
          x + ux * r * 0.35 - uz * gap * side, z + uz * r * 0.35 + ux * gap * side, vx, vz,
          life, 2, 1.6, this._c0, this._c1, 0, y, vy, heading - side * 0.5 * load, r * 0.75, 1,
        );
      }
      if (!slot.still && !slot.launched) {
        const pulls = slot.telegraphKind === 'detonator_fuse' ? 3 : 2;
        for (let i = 0; i < pulls; i++) {
          const a = heading + (i - (pulls - 1) / 2) * 0.9;
          const dx = Math.cos(a), dz = Math.sin(a), reach = r * 1.5;
          this._spawnParticle(
            x + dx * reach, z + dz * reach, vx - dx * reach / life, vz - dz * reach / life,
            life, 1.6, 0.5, this._c1, this._c0, 0, y, vy, a + Math.PI, r * 0.4, 1,
          );
        }
      }
      if (style.useLight && isStart && !slot.kitLit) {
        this._eventLight({ x, y, z }, 'tell', {
          severity: slot.reduced ? 'mark-calm' : 'mark',
          color: style.light,
        });
      }
    },

    // The declared path at its true width and reach. Its edges are broken while the aim can still
    // swing and unbroken once it cannot, so commitment reads without colour. The far bar is the
    // active end, and one light runs from it to the muzzle over the real warning.
    _spawnDoctrineTellLink(slot, style, ax, az, bx, bz, isStart, vx = 0, vz = 0) {
      const dist = Math.hypot(bx - ax, bz - az) || 1;
      const ux = (bx - ax) / dist;
      const uz = (bz - az) / dist;
      const axis = Math.atan2(uz, ux);
      const segs = slot.reduced ? 5 : (isStart ? 9 : 6);
      const n = Math.max(3, Math.round(segs * (this._burst || 1)));
      const life = slot.reduced ? 0.34 : 0.24;
      this._c0.set(style.color0);
      this._c1.set(style.color1);
      const dash = (x, z, size, angle, length) => this._spawnParticle(
        x, z, vx, vz, life, size, size, this._c0, this._c1, 0, 0, 0, angle, length,
        1, // the live danger path outranks breakup fragments
      );
      const path = slot.path;
      if (!path) {
        const step = dist / n;
        for (let i = 1; i <= n; i++) dash(ax + ux * step * i, az + uz * step * i, 1.6, axis, step * 0.5);
        return;
      }
      const half = path.halfWidth;
      const perSide = Math.max(1, Math.floor((n - 2) / 2));
      const span = dist / perSide;
      const swinging = path.follow === 'nose' || (path.follow === 'fuse' && !slot.launched);
      const fill = swinging ? 0.5 : 0.94;
      for (let i = 0; i < perSide; i++) {
        const front = span * (i + fill);
        for (let side = -1; side <= 1; side += 2) {
          dash(ax + ux * front - uz * half * side, az + uz * front + ux * half * side, 1.6, axis, span * fill);
        }
      }
      dash(bx - uz * half, bz + ux * half, 2.4, axis + Math.PI / 2, half * 2);
      if (!slot.launched) {
        const along = dist * (1 - tellLoad(slot));
        dash(ax + ux * along, az + uz * along, 3, axis + Math.PI, Math.min(24, dist * 0.2));
      }
    },

    _doctrineTellOffscreenPoint(origin, ux, uz, uy = 0) {
      const ox = Number(origin && origin.x) || 0;
      const oy = origin?.y ?? 0;
      const oz = Number(origin && origin.z) || 0;
      const fallbackR = tableDoctrineTellCueWu(this.state);
      const camera = this.state && this.state.render && this.state.render.camera;
      const canProject = !!(
        camera
        && camera.isCamera
        && camera.projectionMatrix
        && typeof camera.updateMatrixWorld === 'function'
      );
      if (!canProject) {
        return { x: ox + ux * fallbackR, y: oy + uy * fallbackR, z: oz + uz * fallbackR };
      }
      const scratch = this._doctrineTellScreenScratch || this._trailScreenScratch;
      const pad = 0.78;
      let lo = 0;
      let hi = Math.max(fallbackR, 8);
      let best = 0;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) * 0.5;
        const local = this._toLocalXZ(ox + ux * mid, oz + uz * mid, this._entityLocalXZ);
        scratch.set(local.x, oy + uy * mid, local.z);
        scratch.project(camera);
        const inside = Math.abs(scratch.x) <= pad
          && Math.abs(scratch.y) <= pad
          && scratch.z >= -1
          && scratch.z <= 1;
        if (inside) {
          best = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      return { x: ox + ux * best, y: oy + uy * best, z: oz + uz * best };
    },

    _spawnDoctrineTellOffscreenCue(slot, style, cx, cz, ux, uz, isStart, cy = 0, uy = 0) {
      const reduced = slot.reduced;
      const drift = slot.still ? 0 : 1;
      const life = reduced ? 0.36 : 0.28;
      const bear = Math.atan2(uz, ux);
      // Directional bearing streaks pointing at the real enemy bearing (no rings — owner 2026-11-23).
      this._spawnSprite(SPR_FLASH, cx, cy, cz, life, 3.6, 10.5, style.markOp * (reduced ? 0.7 : 0.9), 0.0, style.color0, ux * 6 * drift, uz * 6 * drift, 2.4, bear);
      if (isStart && !slot.steady) {
        this._spawnSprite(
          SPR_FLASH,
          cx, cy, cz, life * 0.8, 3.0, 8.0, style.coreOp * (reduced ? 0.65 : 1), 0.0, style.color1, ux * 8 * drift, uz * 8 * drift, 2.0, bear,
        );
      }
      this._c0.set(style.color0);
      this._c1.set(style.color1);
      const n = reduced ? 5 : 8;
      for (let i = 0; i < n; i++) {
        const along = 6 + i * (reduced ? 4.5 : 5.5);
        const px = cx + ux * along;
        const pz = cz + uz * along;
        const sp = (10 + i * 3) * drift;
        this._spawnParticle(
          px, pz,
          ux * sp, uz * sp,
          0.22 + i * 0.02, 1.8, 0.1,
          this._c0, this._c1, 2.4, cy + uy * along, uy * sp, bear, undefined, 1,
        );
      }
      if (slot.kind === DOCTRINE_TELL_KIND.FLYBY && !slot.still) {
        this._spawnSprite(SPR_PUFF, cx + ux * 8, cy + uy * 8, cz + uz * 8, life, 4.0, 10.0, style.linkOp, 0.0, style.color1, ux * 12, uz * 12);
      }
      if (style.useLight && isStart) {
        this._eventLight({ x: cx, y: cy, z: cz }, 'tell', { severity: 'link', color: style.light });
      }
    },

    // A tell's deadline is a sim tick, and retry starts that clock over. The slot would
    // keep pulsing for an entity id the new run has already torn down. This pool is the
    // one that survives game:new; releasing it is not a wipe of every other effect.
    _releaseDoctrineTells() {
      const pool = this._doctrineTells;
      if (!pool) return;
      for (let i = 0; i < pool.length; i++) {
        const slot = pool[i];
        slot.cueTick = null; // a new run may repeat an old run's ids and ticks
        if (!slot.alive) continue;
        slot.alive = false;
        slot.entityId = null;
        slot.startTick = null;
        slot.deadlineTick = null;
        slot.age = slot.life || 0;
      }
      this._doctrineTellActive = 0;
    },

    _updateDoctrineTells(dt) {
      const pool = this._doctrineTells;
      if (!pool || !this._doctrineTellActive) return;
      const tick = this.state && Number.isInteger(this.state.tick) ? this.state.tick : null;
      let live = 0;
      for (let i = 0; i < pool.length; i++) {
        const slot = pool[i];
        if (!slot.alive) continue;
        // Tick-owned lifetime: paused/tab render frames (dt) must not burn the sim warning window.
        const cueTick = slot.dangerTell ? doctrineTellPresentationTick(this.state, slot.dangerTell) : tick;
        if (slot.deadlineTick != null && cueTick != null) {
          if (cueTick > slot.deadlineTick) {
            slot.alive = false;
            slot.startTick = null;
            slot.deadlineTick = null;
            continue;
          }
          slot.progress = (cueTick - slot.startTick) / slot.durationTicks;
        } else {
          // Headless fallback only when sim tick is unavailable.
          slot.age += dt;
          if (slot.age >= slot.life) {
            slot.alive = false;
            continue;
          }
          slot.progress = slot.age / slot.life;
        }
        // A source that was drawn and is now gone took its attack with it. One never seen yet keeps
        // its captured point: the body can arrive after the warning.
        const body = cueActor(this, slot.entityId, slot.sourceGeneration, slot.sourceEntity, _enemyDrawn);
        if (!body && slot.seen) {
          slot.alive = false;
          slot.startTick = null;
          slot.deadlineTick = null;
          continue;
        }
        if (body) slot.seen = true;
        if (slot.path) {
          const closing = slot.path.follow === 'fuse' && !slot.launched
            && cueActor(this, slot.targetId, slot.targetGeneration, slot.targetEntity, _targetDrawn);
          placePath(slot, body, closing ? closing.pos : slot.targetPoint);
          shareKitPath(this, slot);
        }
        live++;
        // Re-resolve on/off screen each pulse so a source that enters frame gains its mark and path.
        // Pulse cadence still uses frame dt (visual only; does not retire the tell).
        slot.pulse += dt;
        if (slot.pulse >= DOCTRINE_TELL_PULSE) {
          slot.pulse = 0;
          // Keep the comfort flags current if the player toggles accessibility mid-telegraph.
          slot.still = motionReducedFromSettings(this.state?.settings);
          slot.steady = flashReduced(this.state?.settings);
          slot.reduced = this._isReduced() || slot.still || slot.steady;
          this._spawnDoctrineTellPulse(slot, false);
        }
      }
      this._doctrineTellActive = live;
    },

    _onAiFlee(p) {
      this._emitJuiceCue('ai.flee', p, 1);
    },

    _onAiFormationBroken(p) {
      this._emitJuiceCue('ai.formation_broken', p, 1);
    },
  };
}
