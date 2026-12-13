import { TABLE_HEARING_FAR_WU, tableDoctrineTellCueWu, tableVfxDrawWuFromState } from '../tabletopPolicy.js';
import { doctrineDangerTellEnds, doctrineTellPresentationTick, isDoctrineDangerTellEnd, isRequiredDoctrineDangerTell } from '../../runtime/requiredCombatOutcomes.js';
import { drawnBody } from '../frameView.js';

const _enemyDrawn = { pos: { x: 0, z: 0 } };
const _targetDrawn = { pos: { x: 0, z: 0 } };
const _playerDrawn = { pos: { x: 0, z: 0 } };

function cuePoint(x, z) {
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
}

// The cue's body at the pose it is drawn at this frame (frame record presented()), or null when
// the id no longer names the life the cue was written for. The scratch is overwritten per call.
function cueActor(owner, id, generation, legacyEntity, scratch) {
  const body = drawnBody(owner.state, id, scratch, generation);
  if (!body || body.alive === false) return null;
  if (generation != null) return body.occupantGeneration === generation ? body : null;
  return owner._ent(id) === legacyEntity ? body : null;
}

// Doctrine tell presentation methods run on the owning VFX instance. Pool allocation, event
// registration, and update scheduling remain in vfx.js.
export function createDoctrineTellMethods({
  DOCTRINE_TELL_KIND,
  DOCTRINE_TELL_MIN_LIFE,
  DOCTRINE_TELL_POOL,
  DOCTRINE_TELL_PULSE,
  SPR_FLASH,
  SPR_FRESNEL,
  SPR_PUFF,
  SPR_RING,
  random,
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
      if (p && (p.kind === 'engine_flare' || p.kind === 'attach_spool' || p.kind === 'weapon_charge')) return;
      this._beginDoctrineTell(p || {});
    },

    _onDoctrineTellPhase(p) {
      // Screen-post hold (backbeat choir): only events carrying screenPost reach PowerFx;
      // wind-up phases never do. Fall through afterwards so any danger-tell end still cleans up.
      if (p?.screenPost) this._powerFx?.screenPhase?.(p, this.state);
      if (p?.waspWing != null) return this._powerFx?.endDoctrineTell(p);
      if (!isDoctrineDangerTellEnd(p, this.state?.playerId)) return;
      this._powerFx?.endDoctrineTell(p);
      for (const slot of this._doctrineTells || []) {
        if (slot.alive && slot.dangerTell && doctrineDangerTellEnds(slot.dangerTell, p)) {
          slot.alive = false;
          this._doctrineTellActive--;
        }
      }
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
      // Locked palette tokens (spec2/00 §3). Reduced-motion/flash keeps shape+direction readable
      // with rings only, lower peak opacity, and no event lights.
      if (tellKind === DOCTRINE_TELL_KIND.FLYBY) {
        return {
          color0: '#ff5c5c', color1: '#ffb35c', light: '#ff7040',
          coreOp: reduced ? 0.55 : 0.78, ringOp: reduced ? 0.48 : 0.62,
          linkOp: reduced ? 0.42 : 0.55, useLight: !reduced,
        };
      }
      if (tellKind === DOCTRINE_TELL_KIND.TETHER) {
        return {
          color0: '#39d0ff', color1: '#d7e6ff', light: '#5fd7ff',
          coreOp: reduced ? 0.52 : 0.72, ringOp: reduced ? 0.46 : 0.58,
          linkOp: reduced ? 0.40 : 0.55, useLight: !reduced,
        };
      }
      if (tellKind === DOCTRINE_TELL_KIND.CHARGE) {
        return {
          color0: '#ffb35c', color1: '#ffffff', light: '#ffcc66',
          coreOp: reduced ? 0.55 : 0.80, ringOp: reduced ? 0.48 : 0.65,
          linkOp: reduced ? 0.42 : 0.58, useLight: !reduced,
        };
      }
      if (tellKind === DOCTRINE_TELL_KIND.PACK_CALL) {
        // Reinforcement call: an amber flare over a crimson ring — hot enough to read as danger,
        // distinct from the detonator's saturated red-on-yellow fuse burn.
        return {
          color0: '#ffb35c', color1: '#ff3b1f', light: '#ff8a3c',
          coreOp: reduced ? 0.60 : 0.85, ringOp: reduced ? 0.52 : 0.72,
          linkOp: reduced ? 0.40 : 0.55, useLight: !reduced,
        };
      }
      if (tellKind === DOCTRINE_TELL_KIND.DETONATOR) {
        // Fuse-lit kamikaze: hotter core than the CHARGE tell and a saturated danger link —
        // the line to the target IS the warning ("that fuse is burning toward YOU").
        return {
          color0: '#ff3b1f', color1: '#ffd23c', light: '#ff5030',
          coreOp: reduced ? 0.60 : 0.88, ringOp: reduced ? 0.52 : 0.70,
          linkOp: reduced ? 0.48 : 0.68, useLight: !reduced,
        };
      }
      return {
        color0: '#ffcc44', color1: '#ffb35c', light: '#ffcc44',
        coreOp: reduced ? 0.45 : 0.55, ringOp: reduced ? 0.40 : 0.55,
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
      const reduced = this._isReduced();
      const sourceEntity = this._ent(entityId);
      const targetEntity = this._ent(targetId);
      const sourceGeneration = p.sourceGeneration ?? sourceEntity?.occupantGeneration ?? null;
      const targetGeneration = p.targetGeneration ?? targetEntity?.occupantGeneration ?? null;
      const enemy = cueActor(this, entityId, sourceGeneration, sourceEntity, _enemyDrawn);
      const target = cueActor(this, targetId, targetGeneration, targetEntity, _targetDrawn);
      const sourcePoint = cuePoint(p.sourceX, p.sourceZ) ?? cuePoint(enemy?.pos?.x, enemy?.pos?.z);
      const targetPoint = cuePoint(p.targetX, p.targetZ) ?? cuePoint(target?.pos?.x, target?.pos?.z);
      if (!sourcePoint && !enemy?.pos) return;
      const offscreen = !this._doctrineTellOnScreen(enemy || { pos: sourcePoint });

      // Prefer reusing a slot already tracking this entity; else free → LRU (soonest deadline / lowest life).
      let slot = null;
      const pool = this._doctrineTells;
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
        let worst = pool[0];
        for (let i = 1; i < pool.length; i++) {
          const a = pool[i];
          const aRem = a.deadlineTick != null && Number.isInteger(this.state && this.state.tick)
            ? (a.deadlineTick - this.state.tick)
            : (a.life - a.age);
          const wRem = worst.deadlineTick != null && Number.isInteger(this.state && this.state.tick)
            ? (worst.deadlineTick - this.state.tick)
            : (worst.life - worst.age);
          if (aRem < wRem) worst = a;
        }
        slot = worst;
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
      slot.durationTicks = durationTicks;
      slot.startTick = startTick;
      slot.deadlineTick = deadlineTick;
      slot.offscreen = offscreen;
      slot.reduced = reduced;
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
      scratch.set(local.x, 0, local.z);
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
        const origin = (player && player.pos) || targetPos || this._playerPos();
        if (!origin) return;
        const dx = enemyPos.x - origin.x;
        const dz = enemyPos.z - origin.z;
        const len = Math.hypot(dx, dz);
        if (!(len > 0) || !Number.isFinite(len)) return;
        const ux = dx / len;
        const uz = dz / len;
        const cue = this._doctrineTellOffscreenPoint(origin, ux, uz);
        this._spawnDoctrineTellOffscreenCue(slot, style, cue.x, cue.z, ux, uz, isStart);
        return;
      }

      // On-screen: mark the live enemy and draw a contact link toward the actual target.
      const r = enemy?.radius || slot.sourceRadius;
      this._spawnDoctrineTellEnemyMark(slot, style, enemyPos.x, enemyPos.z, r, isStart);
      if (targetPos) {
        this._spawnDoctrineTellLink(slot, style, enemyPos.x, enemyPos.z, targetPos.x, targetPos.z, isStart);
      }
    },

    _spawnDoctrineTellEnemyMark(slot, style, x, z, r, isStart) {
      const reduced = slot.reduced;
      const life = reduced ? 0.34 : (isStart ? 0.32 : 0.22);
      const s0 = Math.max(3.5, r * 0.7);
      const s1 = Math.max(8, r * (slot.kind === DOCTRINE_TELL_KIND.CHARGE ? 2.2 : 1.7));
      // No rings around enemies (owner 2026-11-23): core glint flash + sizzling sparks carry the tell.
      this._spawnSprite(
        SPR_FLASH, x, 0.2, z, life, s0 * 0.6, s1 * 0.85,
        reduced ? style.ringOp * 0.65 : (isStart ? style.coreOp : style.ringOp * 0.8),
        0.0, isStart ? style.color1 : style.color0, 0, 0,
        slot.kind === DOCTRINE_TELL_KIND.FLYBY ? 2.2 : 1.35, null,
      );
      if (!reduced) {
        this._c0.set(style.color1 || style.color0);
        this._c1.set(style.color0);
        const sparks = slot.kind === DOCTRINE_TELL_KIND.DETONATOR ? 5 : 3;
        for (let i = 0; i < sparks; i++) {
          const a = random() * Math.PI * 2;
          const sp = 14 + random() * 24;
          this._spawnParticle(
            x + Math.cos(a) * r * 0.4, z + Math.sin(a) * r * 0.4,
            Math.cos(a) * sp, Math.sin(a) * sp,
            0.22 + random() * 0.14, 1.7, 0.2,
            this._c0, this._c1, 2.8, 0, 0,
          );
        }
      }
      if (style.useLight && isStart) {
        this._eventLight({ x, z }, 'tell', {
          severity: reduced ? 'mark-calm' : 'mark',
          color: style.light,
        });
      }
    },

    _spawnDoctrineTellLink(slot, style, ax, az, bx, bz, isStart) {
      const dx = bx - ax;
      const dz = bz - az;
      const dist = Math.hypot(dx, dz) || 1;
      const ux = dx / dist;
      const uz = dz / dist;
      const reduced = slot.reduced;
      const segs = reduced ? 5 : (isStart ? 9 : 6);
      const burstMul = this._burst || 1;
      const n = Math.max(3, Math.round(segs * burstMul));
      this._c0.set(style.color0);
      this._c1.set(style.color1);

      // Contact-linked filament: samples the real segment so the tell cannot lie about who is aiming.
      for (let i = 1; i <= n; i++) {
        const t = i / (n + 1);
        const px = ax + dx * t;
        const pz = az + dz * t;
        const drift = (random() - 0.5) * (reduced ? 2.5 : 5);
        const pxp = -uz * drift;
        const pzp = ux * drift;
        const sp = (reduced ? 4 : 8) + random() * (reduced ? 6 : 14);
        // Doctrine-shaped motion bias along the link.
        let vx = ux * sp * 0.35 + pxp * 0.4;
        let vz = uz * sp * 0.35 + pzp * 0.4;
        if (slot.kind === DOCTRINE_TELL_KIND.FLYBY) {
          vx = ux * sp * 1.4;
          vz = uz * sp * 1.4;
        } else if (slot.kind === DOCTRINE_TELL_KIND.TETHER) {
          vx = ux * sp * 0.25 + pxp;
          vz = uz * sp * 0.25 + pzp;
        } else if (slot.kind === DOCTRINE_TELL_KIND.CHARGE) {
          vx = ux * sp * 0.9;
          vz = uz * sp * 0.9;
        }
        this._spawnParticle(
          px + pxp * 0.2, pz + pzp * 0.2,
          vx, vz,
          (reduced ? 0.28 : 0.22) + random() * 0.12,
          slot.kind === DOCTRINE_TELL_KIND.CHARGE ? 2.2 : 1.6,
          0.15,
          this._c0, this._c1,
          2.2, 0, 0, undefined, undefined, 1, // live danger line outranks breakup fragments
        );
      }

      // Midpoint accent so the link reads at a glance even when ships are small on screen (no rings).
      const mx = ax + dx * 0.5;
      const mz = az + dz * 0.5;
      const midLife = reduced ? 0.32 : 0.22;
      const linkAngle = Math.atan2(uz, ux);
      if (slot.kind === DOCTRINE_TELL_KIND.TETHER) {
        this._spawnSprite(SPR_FLASH, mx, 0, mz, midLife, 2.8, 7.0, style.linkOp, 0.0, style.color0, 0, 0, 2.4, linkAngle);
      } else if (slot.kind === DOCTRINE_TELL_KIND.CHARGE) {
        this._spawnSprite(SPR_FLASH, mx, 0, mz, midLife * 0.85, 2.5, 6.5, style.linkOp, 0.0, style.color1, 0, 0, 2.0, linkAngle);
      } else if (slot.kind === DOCTRINE_TELL_KIND.FLYBY) {
        this._spawnSprite(SPR_PUFF, mx, 0, mz, midLife, 3.0, 8.0, style.linkOp * 0.85, 0.0, style.color1, ux * 6, uz * 6);
      }

      // Target end tick — confirms who is under threat without HUD text or rings.
      this._spawnSprite(
        SPR_FLASH,
        bx, 0, bz,
        reduced ? 0.24 : 0.16,
        2.6, reduced ? 5.6 : 6.0,
        style.linkOp * (reduced ? 0.65 : 0.9), 0.0, style.color0, 0, 0, 1.8, linkAngle,
      );
    },

    _doctrineTellOffscreenPoint(origin, ux, uz) {
      const ox = Number(origin && origin.x) || 0;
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
        return { x: ox + ux * fallbackR, z: oz + uz * fallbackR };
      }
      const scratch = this._doctrineTellScreenScratch || this._trailScreenScratch;
      const pad = 0.78;
      let lo = 0;
      let hi = Math.max(fallbackR, 8);
      let best = 0;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) * 0.5;
        const local = this._toLocalXZ(ox + ux * mid, oz + uz * mid, this._entityLocalXZ);
        scratch.set(local.x, 0, local.z);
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
      return { x: ox + ux * best, z: oz + uz * best };
    },

    _spawnDoctrineTellOffscreenCue(slot, style, cx, cz, ux, uz, isStart) {
      const reduced = slot.reduced;
      const life = reduced ? 0.36 : 0.28;
      const bear = Math.atan2(uz, ux);
      // Directional bearing streaks pointing at the real enemy bearing (no rings — owner 2026-11-23).
      this._spawnSprite(SPR_FLASH, cx, 0, cz, life, 3.6, 10.5, style.ringOp * (reduced ? 0.7 : 0.9), 0.0, style.color0, ux * 6, uz * 6, 2.4, bear);
      if (isStart) {
        this._spawnSprite(
          SPR_FLASH,
          cx, 0, cz, life * 0.8, 3.0, 8.0, style.coreOp * (reduced ? 0.65 : 1), 0.0, style.color1, ux * 8, uz * 8, 2.0, bear,
        );
      }
      this._c0.set(style.color0);
      this._c1.set(style.color1);
      const n = reduced ? 5 : 8;
      for (let i = 0; i < n; i++) {
        const along = 6 + i * (reduced ? 4.5 : 5.5);
        const px = cx + ux * along;
        const pz = cz + uz * along;
        const sp = 10 + i * 3;
        this._spawnParticle(
          px, pz,
          ux * sp, uz * sp,
          0.22 + i * 0.02, 1.8, 0.1,
          this._c0, this._c1, 2.4, 0, 0, undefined, undefined, 1,
        );
      }
      if (slot.kind === DOCTRINE_TELL_KIND.FLYBY) {
        this._spawnSprite(SPR_PUFF, cx + ux * 8, 0, cz + uz * 8, life, 4.0, 10.0, style.linkOp, 0.0, style.color1, ux * 12, uz * 12);
      }
      if (style.useLight && isStart) {
        this._eventLight({ x: cx, z: cz }, 'tell', { severity: 'link', color: style.light });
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
        } else {
          // Headless fallback only when sim tick is unavailable.
          slot.age += dt;
          if (slot.age >= slot.life) {
            slot.alive = false;
            continue;
          }
        }
        live++;
        // Re-resolve on/off screen each pulse so a flyby that enters frame gains the enemy link.
        // Pulse cadence still uses frame dt (visual only; does not retire the tell).
        slot.pulse += dt;
        if (slot.pulse >= DOCTRINE_TELL_PULSE) {
          slot.pulse = 0;
          // Keep reduced flag current if the player toggles accessibility mid-telegraph.
          slot.reduced = this._isReduced();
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
