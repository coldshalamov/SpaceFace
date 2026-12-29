// ropeHandlers vfx event handlers, moved out of vfx.js (STRUCT-SPLIT-VFX-HANDLERS-COMBAT).
// Zero behaviour change: bodies are the host methods verbatim with this. -> vfx.;
// vfx.js keeps one-line delegates; subscriptions dispatch through them.

import { drawnBody } from '../../frameView.js';

import { presentCatch } from '../shipTrickVfx.js';
import { recoveryDriveOnline } from '../shipManeuverVfx.js';
import { worldNowFor } from '../../worldFrame.js';
import { SPR_FLASH } from './shared.js';
export function onRopeCatch(vfx, p) {
    const view = p?.catchDv ? vfx._trickView('Reel') : null;
    const anchor = view && vfx._ent(p.targetId);
    if (anchor?.pos) presentCatch(vfx, view, view.ship, anchor, p.catchDv);
  }

export function onTumbleRecovering(vfx, p) {
    if (!p || p.victimId == null || !vfx.state || !vfx.state.render) return;
    if (p.victimId === vfx.state.playerId) return;
    const now = Number(worldNowFor(vfx.state)) || 0;
    const evMap = vfx.state.render.tumbleEvents || (vfx.state.render.tumbleEvents = new Map());
    const startedAt = Number.isFinite(p.startedAt) ? p.startedAt : now;
    const durationS = Math.max(0.1, Number.isFinite(p.recoveryS) ? p.recoveryS : 0.9);
    const until = Number.isFinite(p.recoverUntil) ? p.recoverUntil : (startedAt + durationS);
    evMap.set(p.victimId, {
      mode: 'recover',
      startedAt,
      until,
      durationS,
      pulseCount: Number.isFinite(p.pulseCount) ? Math.max(2, Math.min(3, p.pulseCount | 0)) : 2,
      arrestFrac: Number.isFinite(p.arrestFrac) ? p.arrestFrac : 0.68,
      flipSign: p.flipSign === -1 ? -1 : 1,
      yawSign: p.yawSign === -1 ? -1 : 1,
      initialSpin: Number.isFinite(p.initialSpin) ? p.initialSpin : 0,
    });
    vfx._tumbleBodyQuietEmpty = false;
  }

export function onTumbleRecovered(vfx, p) {
    if (!p || p.victimId == null) return;
    const evMap = vfx.state && vfx.state.render && vfx.state.render.tumbleEvents;
    if (evMap) evMap.delete(p.victimId);
    if (!vfx._scene || !vfx.state || p.victimId === vfx.state.playerId) return;
    const poseEnt = drawnBody(vfx.state, p.victimId, _settleDrawnBody);
    if (!poseEnt?.pos || !recoveryDriveOnline(vfx.state, poseEnt)) return;
    // Clear settle confirmation beat: brief stern drive relight + twin cold-gas trim vents so
    // the player reads the exact moment a tumbled ship locks back onto its helm.
    const pos = poseEnt.pos;
    const vel = poseEnt.vel;
    const r = Math.max(4, poseEnt.radius || 8);
    const hullScale = Math.max(0.85, Math.min(2.4, r / 10));
    const rot = Number(poseEnt.rot) || 0;
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    const rx = -sf;
    const rz = cf;
    const reduced = vfx._isReduced();
    const vx = (vel && Number.isFinite(vel.x)) ? vel.x : 0;
    const vz = (vel && Number.isFinite(vel.z)) ? vel.z : 0;
    const sternX = pos.x - cf * r * 0.82;
    const sternZ = pos.z - sf * r * 0.82;
    vfx._spawnSprite(
      SPR_FLASH, sternX, 0.55, sternZ,
      0.13, 2.2 * hullScale, 5.2 * hullScale,
      reduced ? 0.44 : 0.84, 0, '#d8f4ff',
      vx * 0.35 - cf * 14, vz * 0.35 - sf * 14, 1.8, rot + Math.PI,
    );
    const jetLen = (reduced ? 6.0 : 10.5) * hullScale;
    const jetW = (reduced ? 0.42 : 0.68) * hullScale;
    vfx._spawnProjectileTrailStreak(
      sternX - cf * jetLen * 0.45, 0.42, sternZ - sf * jetLen * 0.45,
      0.16, jetW, jetLen,
      reduced ? 0.45 : 0.88, '#9be8ff',
      vx * 0.35 - cf * 44, vz * 0.35 - sf * 44,
      -cf, -sf, 0.82,
    );
    if (!reduced) {
      vfx._c0.set('#e8f7ff'); vfx._c1.set('#3b6078');
      for (let side = -1; side <= 1; side += 2) {
        vfx._spawnParticle(
          pos.x + cf * r * 0.42 + rx * side * r * 0.42,
          pos.z + sf * r * 0.42 + rz * side * r * 0.42,
          vx * 0.4 + rx * side * 20, vz * 0.4 + rz * side * 20,
          0.22, 1.5 * hullScale, 0.35 * hullScale,
          vfx._c0, vfx._c1, 2.6, 0.5, 0.4,
        );
      }
    }
  }


const _settleDrawnBody = { pos: { x: 0, z: 0 } };