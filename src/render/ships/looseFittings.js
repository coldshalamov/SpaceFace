import { Quaternion, Vector3 } from 'three';
import { BODY_TIER_FRACTIONS } from '../vfx/bodyHitRead.js';

// In the moving hull core's coordinates, before ship radius normalization.
// Each breakaway assembly has one surviving fastening. Its skins, indicator
// lenses and hardware have different quantization scales and local origins.
function hinge(hook, pivot, axis, degrees) {
  return { hook: '_HOOK_SECONDARY_' + hook + '_', pivot: new Vector3(...pivot),
    axis: new Vector3(...axis).normalize(), angle: degrees * Math.PI / 180 };
}

const fittings = {
  RANGER: hinge('TANK', [-1.2, .2, -1.04], [0, -1, -.6], 16), // clear the aft brace at the forward pipe union
  ATLAS: hinge('CRANE', [-2.05, 1.2, 0], [.6, 1, 0], 19), // foot of the gantry
  IRONBACK: hinge('HOPPER', [1.95, 1.78, 0], [0, 0, 1], 43), // paired hatch pins
  MULE: hinge('MAST', [2.2, 1.55, 1.12], [.45, 0, 1], 61),
  PELICAN: hinge('MAST', [-3, 1.6, .7], [.45, 0, 1], 61),
};

// The package gives each material a private transform above its render leaf.
// Rotate those frames together. Leave the actual motion owner, weapon mounts,
// sockets, shared geometry and the existing critical visibility cut alone.
export function bindLooseFittings(secondary) {
  let joint, frames;
  for (const leaf of secondary) {
    const frame = leaf.parent, core = frame?.parent;
    if (core?.name !== 'MOTION_HULL_CORE' || frame.children.length !== 1) continue;
    const hull = core.parent?.name.split('_', 1)[0];
    const fitting = fittings[hull];
    if (!fitting || !frame.name.includes(fitting.hook)) continue;
    joint = fitting;
    (frames ??= []).push({ frame, rest: frame.position.clone(), orientation: frame.quaternion.clone() });
  }
  if (!joint) return null;

  const [loose, shed] = BODY_TIER_FRACTIONS;
  const turn = new Quaternion();
  let last = 0;
  return function seatFittings(frac) {
    // The initial break gives a visible kink, then the free end settles
    // farther out as the hull approaches shedding. No clock or noise.
    const bend = frac > loose ? 0 : .32 + .68 * Math.min(1, (loose - frac) / (loose - shed));
    // Flight stock can restore every local transform between occupants.
    if (bend === last && (!bend || !frames[0].frame.quaternion.equals(frames[0].orientation))) return;
    last = bend;
    if (bend) turn.setFromAxisAngle(joint.axis, joint.angle * bend);
    for (const { frame, rest, orientation } of frames) {
      frame.position.copy(rest);
      frame.quaternion.copy(orientation);
      if (bend) {
        frame.position.sub(joint.pivot).applyQuaternion(turn).add(joint.pivot);
        frame.quaternion.premultiply(turn);
      }
      frame.updateMatrix();
    }
  };
}
