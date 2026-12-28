import { clamp } from '../../core/math.js';

// Render springs only. The native body has already received its impulse.
export function kickContactSprings(rec, player, pushX, pushZ, dv, cx, cz) {
  const intensity = clamp(dv / 28, 0, 1.6);

  // Ship frame: +X forward, +Z starboard (same convention as flight telemetry).
  const rot = Number.isFinite(rec.rot) ? rec.rot : 0;
  const cf = Math.cos(rot);
  const sf = Math.sin(rot);
  const pushFwd = pushX * cf + pushZ * sf;
  const pushLat = pushX * -sf + pushZ * cf;

  // Lever arm from the measured contact point, normalized by hull radius.
  let leverFwd = 0;
  let leverLat = 0;
  let leverYaw = 0;
  if (cx != null) {
    const rx = cx - rec.px;
    const rz = cz - rec.pz;
    const invR = 1 / (Number.isFinite(rec.radius) && rec.radius > 0 ? rec.radius : 12);
    leverFwd = clamp((rx * cf + rz * sf) * invR, -1.4, 1.4);
    leverLat = clamp((rx * -sf + rz * cf) * invR, -1.4, 1.4);
    leverYaw = clamp((rx * pushZ - rz * pushX) * invR, -1.4, 1.4); // r × push
  }

  // A longitudinal hit out on a wing dips the loaded shoulder. Centreline
  // strikes stay level. Bound the springs when several contacts arrive together.
  const shoulder = Math.abs(pushFwd) * leverLat * 0.42;
  rec.flinchVelPitch = clamp(rec.flinchVelPitch - pushFwd * (0.55 + Math.abs(leverFwd) * 0.9) * intensity * 3.2, -8, 8);
  rec.flinchVelRoll = clamp(rec.flinchVelRoll + (pushLat * (0.55 + Math.abs(leverLat) * 0.9) + shoulder) * intensity * 3.6, -8, 8);
  // NPCs get their yaw from the solver already; this swing still helps them read the impact
  // direction — it is small beside the real angular response and shares the damped spring.
  if (!player) rec.impactVelYaw = clamp(rec.impactVelYaw + leverYaw * intensity * 2.4, -6, 6);
  rec.flinchX = clamp(rec.flinchX + pushFwd * intensity * 0.30, -1.2, 1.2);
  rec.flinchZ = clamp(rec.flinchZ + pushLat * intensity * 0.30, -1.2, 1.2);
  rec.flinchShudder = Math.min(0.4, rec.flinchShudder + intensity * 0.3);
}
