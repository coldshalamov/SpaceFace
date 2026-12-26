// PL-38 The tug of war — two Io pirates pulling opposite ends of one crate on a shared rope.
// Cut the rope and it floats free; throw a third rope on it and haul it clear and it is yours.

import { laneEncounter, laneSite, actor, drift, playerAttached } from '../plantLane.js';
import { keep } from '../plantSupport.js';

export const PL38_ROPE_CUT_EVENT = 'plants:pl38:ropeCut';
export const PL38_THIRD_ROPE_EVENT = 'plants:pl38:thirdRope';

export const PL38_TUNING = Object.freeze({
  plId: 'pl38',
  ...laneSite('sector_io_reach', -920, -780, 620),
  pirateOffsetWu: 90,
  cutMinClosingWuS: 26,
  custodyDistanceWu: 200,
  rewardCr: 800,
});

const T = PL38_TUNING;
function onRope(state, scene, id) {
  if (id == null) return false;
  const ref = scene.crate?.id === id ? scene.crate : scene.pirates?.find(pirate => pirate.id === id);
  if (!ref) return false;
  // A broken line can be reported just after its pirate disappeared.
  if (!state.entities.has(id)) return true;
  const data = actor(state, ref)?.data;
  return !!(data?.pl38Crate || data?.pl38Pirate);
}

export const pl38TugOfWar = laneEncounter({
  name: 'plants38', site: T,
  bind(on, state) {
    const cut = scene => {
      const crate = actor(state, scene.crate);
      if (scene.ropeCut || !crate?.data?.pl38Crate) return;
      scene.ropeCut = crate.data.ropeCut = true;
      const t = Number.isFinite(state.simTime) ? state.simTime : 0;
      this.bus.emit(PL38_ROPE_CUT_EVENT, { crateId: crate.id, t });
    };
    const broken = (scene, p) => {
      if (onRope(state, scene, p.targetId) || onRope(state, scene, p.ownerId) || onRope(state, scene, p.actorId)) cut(scene);
    };
    on('tether:cut', broken);
    on('tether:broken', broken);
    on('physics:impact', (scene, p) => {
      if (scene.ropeCut || !(Number(p.preSolveClosingSpeed) >= T.cutMinClosingWuS)) return;
      const a = p.aId ?? p.entityId, b = p.bId ?? p.otherId;
      if (a == null || b == null) return;
      if (String(a) !== String(state.playerId) && String(b) !== String(state.playerId)) return;
      if (onRope(state, scene, a) || onRope(state, scene, b)) cut(scene);
    });
  },
  actors() {
    return {
      crate: {
        type: 'debris', mass: 55, radius: 10, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl38Crate: true, tetherable: true, scanLabel: 'CONTESTED CRATE' },
      },
      pirates: [-1, 1].map(side => ({
        type: 'ship', team: 2, mass: 50, radius: 9,
        pos: { x: T.anchor.x + side * T.pirateOffsetWu, z: T.anchor.z }, vel: { x: side * 8, z: 0 },
        data: { pl38Pirate: true, scanLabel: 'CRATE PIRATE' },
      })),
    };
  },

  step(scene, state, player, dt, now) {
    const crate = actor(state, scene.crate);
    if (!crate || crate.alive === false || !crate.pos || !crate.data?.pl38Crate) return;

    // While the pirates still pull against each other the crate moves at one fifth speed.
    const latched = playerAttached(state, crate);
    const hauling = latched || crate.data.playerHauling === true;
    if (crate.vel) drift(crate, dt, hauling || scene.ropeCut ? 1 : 0.2);

    if (latched && !scene.thirdRopeLatchPos) {
      scene.thirdRopeLatchPos = { x: crate.pos.x, z: crate.pos.z };
      if (this.bus) this.bus.emit(PL38_THIRD_ROPE_EVENT, { crateId: crate.id, t: now });
    }
    if (!scene.rewarded && scene.thirdRopeLatchPos && hauling) {
      crate.data.playerHauling = true;
      // The player's latch drags the crate toward the player.
      if (crate.vel) {
        const dx = player.pos.x - crate.pos.x;
        const dz = player.pos.z - crate.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        crate.vel.x += (dx / d) * 160 * dt;
        crate.vel.z += (dz / d) * 160 * dt;
      }
      const hauled = Math.hypot(crate.pos.x - scene.thirdRopeLatchPos.x, crate.pos.z - scene.thirdRopeLatchPos.z);
      if (hauled >= T.custodyDistanceWu) {
        scene.rewarded = keep(this);
        if (this.bus) {
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl38_third_rope', label: 'CONTESTED CRATE' });
          this.bus.emit('toast', { text: 'Third rope wins. The crate is yours.', kind: 'good', ttl: 3.2 });
        }
      }
    }
  },
});
