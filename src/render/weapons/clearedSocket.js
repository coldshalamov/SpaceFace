import { fittedGunSocketName } from '../../data/playerGunMounts.js';
import { readPresentedPose } from '../presentedFrameRecord.js';

// Collision shortens the segment from the hull centre to this particular barrel.
// Reapply that fraction in the displayed pose, without moving the metal socket.
export function fittedMuzzlePose(state, helpers, ownerId, slot, fraction, out) {
  const tip = helpers?.socketWorldPose?.(ownerId, fittedGunSocketName(slot));
  if (!tip || fraction == null || !(fraction >= 0 && fraction < 1)) return tip;
  const owner = state.entities?.get(ownerId);
  if (!owner?.pos) return null;
  readPresentedPose(owner, state, out);
  out.x += (tip.x - out.x) * fraction;
  out.z += (tip.z - out.z) * fraction;
  out.y = Number.isFinite(tip.y) ? out.y + (tip.y - out.y) * fraction : undefined;
  return out;
}
