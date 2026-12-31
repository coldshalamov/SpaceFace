// PL-47 The hot container — one glowing box in a Vesta convoy, and every other hull in the
// convoy keeping a wide berth. They know something. Now you know too.

import { laneEncounter, laneSite, actor, movingActor, playerImpact, holdCourse } from '../plantLane.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { plantBodiesInRadius, plantOwnsBody } from '../plantEntityViews.js';
import { coast } from '../plantMotion.js';

export const PL47_DISTURBED_EVENT = 'plants:pl47:disturbed';

export const PL47_TUNING = Object.freeze({
  plId: 'pl47',
  ...laneSite('sector_vesta_forge', 2500, -1700, 640),
  berthWu: 180,
  convoySpeedWuS: 20,
  disturbMinClosingWuS: 22,
  impulseRangeWu: 160,
});

const T = PL47_TUNING;

function disturb(plant, scene) {
  const { state, bus } = plant;
  const hot = actor(state, scene.hot);
  if (scene.disturbed || !hot?.data?.pl47HotContainer || hot.alive === false || !hot.pos) return;
  scene.disturbed = true;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  // The vent shoves nearby hulls, including the pilot, through the physics owner.
  const bodies = plantBodiesInRadius(state, hot.pos, T.impulseRangeWu, []);
  for (const e of bodies) {
    if (!e.pos || e.id === hot.id || !plantOwnsBody(state, e)) continue;
    if (e.type === 'projectile' || e.type === 'fx' || e.type === 'pickup' || !isDynamicPhysicsBodyEntity(e)) continue;
    const dx = e.pos.x - hot.pos.x, dz = e.pos.z - hot.pos.z;
    const d = Math.hypot(dx, dz);
    if (d === 0) continue;
    queuePhysicsImpulse(e, { x: (dx / d) * 90, z: (dz / d) * 90 }, { source: 'plants:pl47:ventBurst' });
  }
  bus.emit(PL47_DISTURBED_EVENT, { containerId: hot.id, t: now });
  bus.emit('presentation:vfxCue', { id: 'thermal.mark', kind: 'thermalMark',
    pos: { x: hot.pos.x, z: hot.pos.z }, radius: T.impulseRangeWu * 0.5, life: 0.9, color: '#ff7a30' });
  bus.emit('audio:sfx', { id: 'vent_burst' });
  bus.emit('toast', { text: 'Now you know why the convoy kept back.', kind: 'warn', ttl: 3.6 });
}

export const pl47HotContainer = laneEncounter({
  name: 'plants47', site: T,
  bind(on, state) {
    on('physics:impact', (scene, hit) => {
      if (scene.disturbed || !playerImpact(state, scene.hot?.id, hit)) return;
      const closing = Number(hit.preSolveClosingSpeed ?? hit.closingSpeed ?? hit.speed);
      if (closing >= T.disturbMinClosingWuS) disturb(this, scene);
    });
    on('tether:attached', (scene, p) => {
      const owner = p.actorId ?? p.ownerId;
      if (owner != null && String(owner) === String(state.playerId)
        && scene.hot && (p.targetId ?? p.entityId) === scene.hot.id) disturb(this, scene);
    });
  },
  actors() {
    return {
      hot: {
        type: 'debris', mass: 70, radius: 11, collides: true,
        pos: { ...T.anchor }, vel: { x: T.convoySpeedWuS, z: 0 },
        data: { pl47HotContainer: true, heatStress: true, tetherable: true, scanLabel: 'HOT CONTAINER', nonHostile: true },
      },
      escorts: [-T.berthWu, T.berthWu].map(offset => ({
        type: 'ship', team: 0, mass: 95, radius: 12,
        pos: { x: T.anchor.x, z: T.anchor.z + offset }, vel: { x: T.convoySpeedWuS, z: 0 },
        data: { pl47ConvoyShip: true, nonHostile: true, scanLabel: 'CONVOY' },
      })),
    };
  },

  step(scene, state, player, dt, now) {
    const hot = movingActor(state, scene.hot);
    if (hot?.data.pl47HotContainer) coast(hot);
    for (const ref of scene.escorts) {
      const escort = movingActor(state, ref);
      if (escort?.data.pl47ConvoyShip) holdCourse(state, escort, T.convoySpeedWuS, 0, now);
    }
  },
});
