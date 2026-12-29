import { clamp, finite } from '../../core/math.js';
import { PROPULSION_PROFILES } from '../../core/flight/propulsionCatalog.js';
import { resolveActuatorScale } from '../../presentation/jetDemand.js';
import { fitFlightHardware } from './flightHardware.js';

// Each stop is inside the swept volume of the corresponding Forge action.
// +X is forward. Both hinges roll together in a turn, opposite ways on
// braking. The dish turns against yaw to keep its old bearing briefly.
const stops = {
  wasp_winglet_p: [0, 14, 1], wasp_winglet_s: [0, 14, -1],
  hornet_flap_p: [0, 8, 1], hornet_flap_s: [0, 8, -1],
  hornet_canard_p: [2, 8, 1], hornet_canard_s: [2, 8, -1],
  kestrel_dish: [1, 26, 0],
};

// A critically damped second-order servo. Reversing the helm preserves
// velocity. With constant input, subdivision of a frame changes nothing.
function follow(servo, target, dt, rate) {
  if (!dt || (target === servo.value && !servo.speed)) return servo.value;
  const gap = servo.value - target;
  const c = servo.speed + rate * gap;
  const decay = Math.exp(-rate * dt);
  servo.speed = (servo.speed - rate * c * dt) * decay;
  servo.value = target + (gap + c * dt) * decay;
  if (Math.abs(gap) < .0001 && Math.abs(servo.speed) < .001) {
    servo.value = target;
    servo.speed = 0;
  }
  return servo.value;
}

export function createFlightTrim(controller, root) {
  const rig = controller.rigId;
  if (!controller.groups || (rig !== 'kestrel_dish' && rig !== 'wasp' && rig !== 'hornet')) return null;
  const servos = new Map();
  for (const group of controller.groups.values()) {
    const { binding } = group;
    if (rig !== 'kestrel_dish') fitFlightHardware(group);
    const stop = stops[binding.id];
    if (stop) {
      const half = stop[1] * Math.PI / 360;
      servos.set(binding, { axis: stop[0], sin: Math.sin(half), cos: Math.cos(half),
        side: stop[2], value: 0, speed: 0 });
    } else if (binding.id.startsWith('kestrel_iris_')) {
      const [, y, z] = binding.restPose.translation;
      // Partial closure at full dry thrust. Prime (.40 m) and ignition
      // (.72 m) still get their own distinct steps.
      const travel = -.30 / Math.hypot(y, z);
      servos.set(binding, { axis: -1, y: y * travel, z: z * travel, value: 0, speed: 0 });
    }
  }
  if (!servos.size) return null;

  // The Hornet sheds its port gun pod on critical damage. Its sliding
  // collar lives on a different pivot, so follow the existing damage
  // driver even when reduced motion has parked the flight servos.
  const port = controller.groups.get('hornet_tippod_p');
  const collars = port?.nodes.flatMap(node =>
    node.children.filter(child => child.name === 'FlightTrim_hornet_tippod_p'));

  let at, heading, vx, vz, dt, turn, brake, burn, drive;
  let scale = resolveActuatorScale(null);
  function reset() {
    at = undefined;
    for (const servo of servos.values()) servo.value = servo.speed = 0;
  }

  // Fade into a bounded pose instead of stacking two full excursions.
  // A scan, boost, flinch or combat tell takes the hinge back immediately
  // with a quick ease out, then the slower flight servo picks it back up.
  function mix(binding, delta) {
    const servo = servos.get(binding);
    if (!servo) return;
    const { axis, side } = servo;
    let demand = burn;
    if (axis === 0) demand = turn + side * brake;
    if (axis === 1) demand = turn;
    if (axis === 2) demand = -.65 * turn + side * (.85 * brake - .43 * burn);
    const rate = !delta.ambient ? 48 : axis === 1 ? 14 : axis === 2 ? 18 : 24;
    const value = clamp(follow(servo, delta.ambient ? clamp(demand, -1, 1) : 0, dt, rate), -1, 1);
    if (!value) return;
    const weight = Math.abs(value);
    if (axis === -1) {
      const t = delta.t, keep = delta.hasT ? 1 - weight : 0;
      t[0] *= keep;
      t[1] = t[1] * keep + servo.y * weight;
      t[2] = t[2] * keep + servo.z * weight;
      delta.hasT = true;
      return;
    }
    // Shortest-path normalized lerp keeps the idle drift at light loads.
    const q = delta.q;
    const keep = delta.hasR ? (q[3] < 0 ? weight - 1 : 1 - weight) : 0;
    q[0] *= keep; q[1] *= keep; q[2] *= keep;
    q[axis] += servo.sin * value;
    q[3] = (delta.hasR ? q[3] * keep : 1 - weight) + servo.cos * weight;
    const inv = 1 / Math.hypot(q[0], q[1], q[2], q[3]);
    q[0] *= inv; q[1] *= inv; q[2] *= inv; q[3] *= inv;
    delta.hasR = true;
  }

  function sample(entity, now, a11y) {
    if (collars) {
      const shed = root.userData.damageState === 'critical' || entity?.type === 'wreck';
      for (const collar of collars) collar.visible = !shed;
    }
    if (!entity || !Number.isFinite(now) || a11y?.reducedMotion || a11y?.motionReduce
        || entity.type === 'wreck' || entity.alive === false || entity.flags?.docked || entity.hull <= 0) {
      reset();
      return null;
    }
    if (now < at || now - at > .5) reset();
    dt = at === undefined ? 0 : now - at;
    const a = entity._nozzleControl || entity._flightFrame?.actuators;
    const id = a?.driveId || entity._flightFrame?.driveId;
    if (drive !== id) {
      drive = id;
      scale = resolveActuatorScale(PROPULSION_PROFILES[id]);
    }
    const rot = finite(entity.rot), x = finite(entity.vel?.x), z = finite(entity.vel?.z);
    const angle = rot - heading;
    const observed = dt ? Math.atan2(Math.sin(angle), Math.cos(angle)) / dt : 0;
    const yaw = Math.abs(entity.angVel) > .001 ? finite(entity.angVel) : observed;
    // Project the change of world velocity, so turning in a drift
    // doesn't light the drive on actors with no published nozzle data.
    const accel = dt && !a ? ((x - vx) * Math.cos(rot) + (z - vz) * Math.sin(rot)) / dt : 0;
    const cut = a?.disabled || a?.arrest || a?.limitReason === 'drive-unavailable';
    turn = cut ? 0 : clamp(yaw / 2.2 + finite(a?.yaw) / scale.yaw * .35, -1, 1);
    brake = cut ? 0 : clamp(a ? finite(a.reverse) / scale.reverse : -accel / 100, 0, 1);
    burn = cut ? 0 : clamp(a ? finite(a.main) / scale.main : accel / 100, 0, 1);
    at = now; heading = rot; vx = x; vz = z;
    return mix;
  }
  return { reset, sample };
}
