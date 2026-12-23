// Every enemy attack winds up in the hull. One row of data per kind, one envelope for all of them:
// COCK for the first 70 %, CATCH for the last 30 %, then a release that snaps past rest and settles.
// The clock is the sim's own wind-up (`ai:telegraph` durationTicks); nothing here retimes a fight.
//
// back: hull lengths toward the tail. pitch (+ nose down), roll, yaw: degrees; roll and yaw take the
// hull's handedness. shiver: degrees of yaw at Hz, rising through the wind-up. rocks: full roll rocks.

const pose = (back, pitch, roll = 0, yaw = 0, shiverDeg = 0, shiverHz = 0, rocks = 0) =>
  Object.freeze({ back, pitch, roll, yaw, shiverDeg, shiverHz, rocks });

export const WINDUP_POSES = Object.freeze({
  wasp_swarmer: pose(0.12, 8),
  detonator_dart: pose(0.10, 0, 0, 0, 3, 10),
  lancer_sniper: pose(0.06, -3),
  bruiser_brawler: pose(0.15, 5, 0, 0, 1.5, 6),
  choir_zealot: pose(0, 0, 20),
  warden_escort: pose(0, -4),
  pd_screen_escort: pose(0.05, 0, 0, 0, 0.8, 16),
  mine_layer_jackal: pose(0, 6),
  corsair_raider: pose(0.08, 4, 25),
  reaver_pirate: pose(0, 0, 6, 0, 0, 0, 3),
  quiet_ghost: pose(0.10, 6),
  customs_cutter: pose(0, -5, 0, 0, 0.6, 20),
  patrol_lawman: pose(0.10, 3),
  tether_control_raider: pose(0, 0, 12, 10),
  field_anchor_controller: pose(0, -2),
  default: pose(0.08, 5),
});

const COCK_SHARE = 0.7;
const SNAP_S = 0.06;
const SETTLE_S = 0.18;
const REDUCED = 0.3;
export const WINDUP_TAIL_S = SNAP_S + SETTLE_S;

/** How far the hull is into its cocked pose at `ageS` of a `W` second wind-up. */
export function windupEnvelope(ageS, W, reduced) {
  if (!Number.isFinite(ageS) || ageS < 0 || !(W > 0)) return 0;
  const full = reduced ? REDUCED : 1;
  if (ageS < COCK_SHARE * W) return full * (1 - (1 - ageS / (COCK_SHARE * W)) ** 3);
  if (ageS < W) return full;
  if (ageS < W + SNAP_S) {
    const k = (ageS - W) / SNAP_S;
    return reduced ? REDUCED * (1 - k * k) : 1 - 1.15 * k * k;
  }
  if (reduced || ageS >= W + WINDUP_TAIL_S) return 0;
  return -0.15 * (1 - (ageS - W - SNAP_S) / SETTLE_S) ** 3;
}

/** The hull's wind-up pose, in hull lengths and radians, written into `out`. */
export function windupPose(row, ageS, W, reduced, hand, out) {
  const e = windupEnvelope(ageS, W, reduced);
  const d = Math.PI / 180;
  out.back = row.back * e;
  out.pitch = row.pitch * d * e;
  out.roll = row.roll * d * e * hand;
  out.yaw = row.yaw * d * e * hand;
  if (!(ageS >= 0 && ageS < W)) return out;
  if (row.shiverDeg > 0 && !reduced) {
    out.yaw += row.shiverDeg * d * (ageS / W) * Math.sin(2 * Math.PI * row.shiverHz * ageS);
  }
  if (row.rocks > 0) {
    out.roll = row.roll * d * hand * Math.sin(2 * Math.PI * row.rocks * ageS / W) * (reduced ? REDUCED : 1);
  }
  return out;
}

/** How many of the hull's seams the wind-up has lit, 0..1: stern first, all of them at the catch. */
export function windupCharge(ageS, W) {
  if (!(ageS >= 0 && ageS < W)) return 0;
  return Math.min(1, ageS / (COCK_SHARE * W));
}
