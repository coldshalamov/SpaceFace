// One panel query for conventional projectiles and Blood bolts. Blood keeps the
// grid, pierces and swap-removals. Only shots whose swept box reaches a live
// panel ask the host for a possible crossing. The nearer contact wins.
import { F_DT, H_QN } from '../core/battle/battleLayout.js';
import { PYLON_CONTACT } from './pylonShieldPolicy.js';
import { acceptIntercept, bellMirror, heldMirror, interceptSegment, pylonMirror } from './pylonShieldQuery.js';

const ROUND = PYLON_CONTACT.PROJECTILE;
const HOSTILE = Object.freeze({ fallbackTeam: 1 });
const FRIENDLY = Object.freeze({ fallbackTeam: 0 });

function include(box, mirror) {
  if (!mirror?.blocking) return;
  for (const pair of mirror.pairs || mirror.bells) {
    const b = pair.bounds;
    if (!b) continue;
    box.minX = Math.min(box.minX, b.minX);
    box.maxX = Math.max(box.maxX, b.maxX);
    box.minZ = Math.min(box.minZ, b.minZ);
    box.maxZ = Math.max(box.maxZ, b.maxZ);
  }
}

export function createPanelShotPass(state) {
  const box = {}, price = { damage: 0 };
  return ({ world, origin }) => {
    const { call, h, f, shot } = world;
    if (!h[H_QN]) return call.shots();
    box.minX = box.minZ = Infinity;
    box.maxX = box.maxZ = -Infinity;
    include(box, pylonMirror(state));
    include(box, bellMirror(state));
    include(box, heldMirror(state));
    if (box.minX > box.maxX) return call.shots();

    // The broad phase is in local f32 coordinates. Leave a small margin for
    // rounding here. The shield's own sweep decides the actual world contact.
    const x0 = box.minX - origin.x - 0.01, z0 = box.minZ - origin.z - 0.01;
    const x1 = box.maxX - origin.x + 0.01, z1 = box.maxZ - origin.z + 0.01;
    let at = 0, clip = -1, hit = null, shooter = null;
    for (;;) {
      const row = call.panel_shots(at, clip, x0, z0, x1, z1);
      if (row === 0) return;
      if (row < 0) {
        // This is the only debit. A wall or hull in front costs the panel
        // nothing. The next query sees the debit before the pool is drained.
        acceptIntercept(state, hit, ROUND, price, shooter);
        at = -row - 1;
        clip = -1;
        continue;
      }
      at = row - 1;
      const dt = Math.min(shot.Q_LIFE[at], f[F_DT]);
      const x = shot.Q_X[at] + origin.x, z = shot.Q_Z[at] + origin.z;
      const enemy = shot.Q_TEAM[at] === 1;
      // A shot Shove returned is ours. A hostile source keeps its generation
      // even when the firing slot has already been reused.
      const slot = shot.Q_SHOOTER[at] - 1;
      shooter = !enemy ? state.playerId : slot >= 0 ? `light:${slot}:${shot.Q_SHOOTER_GEN[at]}` : 'light';
      price.damage = shot.Q_DAMAGE[at];
      hit = interceptSegment(state, ROUND, shooter, x, z, x + shot.Q_VX[at] * dt, z + shot.Q_VZ[at] * dt,
        shot.Q_R[at], enemy ? HOSTILE : FRIENDLY);
      // The shared contact stays valid through the native call. Two is past
      // the end of this step. Minus one means a fresh, unexamined slot.
      clip = hit ? hit.t : 2;
    }
  };
}
