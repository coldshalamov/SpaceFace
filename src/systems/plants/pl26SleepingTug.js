// PL-26 The sleeping tug — a miner asleep at the stick in Mouth Four, Ceres. One honest bump
// and he is up. He is up.

import { laneEncounter, laneSite, actor, drift } from '../plantLane.js';

export const PL26_WOKE_EVENT = 'plants:pl26:wokeUp';

export const PL26_TUNING = Object.freeze({
  plId: 'pl26',
  ...laneSite('sector_ceres_belt', -720, -640, 560),
  wakeMinClosingWuS: 6,
  contactRangeWu: 34,
  wakeSpeedWuS: 30,
});

const T = PL26_TUNING;

function wake(scene, tug, now, bus) {
  if (scene.awake) return;
  scene.awake = true;
  if (tug.vel) { tug.vel.x = T.wakeSpeedWuS; tug.vel.z = -T.wakeSpeedWuS * 0.4; }
  if (tug.data) tug.data.asleep = false;
  if (bus) {
    bus.emit(PL26_WOKE_EVENT, { tugId: tug.id, t: now });
    bus.emit('toast', { text: "I'm up. I'm up.", kind: 'info', ttl: 2.8 });
  }
}

export const pl26SleepingTug = laneEncounter({
  name: 'plants26', site: T,
  receipt: false,
  needsVelocity: true,
  actors() {
    return {
      tug: {
        type: 'ship', team: 0, mass: 110, radius: 13,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl26SleepingTug: true, nonHostile: true, scanLabel: 'MOUTH FOUR TUG' },
      },
    };
  },
  bind(on, s) {
    on('physics:impact', (scene, p) => {
      if (scene.awake || !scene.tug) return;
      const aId = p.aId != null ? p.aId : p.entityId;
      const bId = p.bId != null ? p.bId : p.otherId;
      if (aId !== scene.tug.id && bId !== scene.tug.id) return;
      const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
      if (closing < T.wakeMinClosingWuS) return;
      const tug = actor(s, scene.tug);
      if (tug) wake(scene, tug, Number.isFinite(s.simTime) ? s.simTime : 0, this.bus);
    });
  },
  step(scene, state, player, dt, now) {
    const tug = actor(state, scene.tug);
    if (!tug || tug.alive === false || !tug.pos || !tug.vel) return;

    if (!scene.awake) {
      // Proximity contact: drifting into him slow counts too, if the closing speed is real.
      const dx = player.pos.x - tug.pos.x;
      const dz = player.pos.z - tug.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= T.contactRangeWu) {
        const closing = Math.hypot(player.vel.x || 0, player.vel.z || 0);
        if (closing >= T.wakeMinClosingWuS) wake(scene, tug, now, this.bus);
      }
    } else {
      // Awake: the tug trundles its slow circuit, jolt long forgotten.
      drift(tug, dt);
    }
  },
});
