// PL-76 The Veil lighthouse — the beam sweeps one full turn every 24 seconds. Ride inside it
// for the whole turn and the keeper answers.

import { laneEncounter, laneSite } from '../plantLane.js';

export const PL76_FLASHED_EVENT = 'plants:pl76:flashedTwice';

export const PL76_TUNING = Object.freeze({
  plId: 'pl76',
  ...laneSite('sector_veil_nebula', 640, 680, 640),
  beamPeriodS: 24,
  beamRangeWu: 420,
  beamHalfAngleRad: 0.32,
});

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const T = PL76_TUNING;

function flashLamp(bus) {
  bus?.emit('presentation:vfxCue', { id: 'plants.pl76.keeperFlash', lane: 'plants',
    pos: { x: PL76_TUNING.anchor.x, z: PL76_TUNING.anchor.z }, color: '#eaf6ff', particles: 4, lights: 2, magnitude: 2 });

}

export const pl76LighthouseBeam = laneEncounter({
  name: 'plants76', site: T,
  receipt: false,
  enter(scene) {
    // The sweep still runs in a simulation without a scenery spawner.
    scene.sweptRad = 0;
    if (typeof this.helpers.spawnEntity === 'function') {
      this.helpers.spawnEntity({
        type: 'prop', mass: 0, radius: 18, collides: false, physicsBody: false,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl76Lighthouse: true, nonHostile: true, scanLabel: 'VEIL LIGHTHOUSE' },
      });
    }
  },
  step(scene, state, player, dt, now) {
    if (scene.secondFlashAt != null && now >= scene.secondFlashAt) {
      scene.secondFlashAt = null;
      flashLamp(this.bus);
    }
    if (scene.flashed) return;

    // The beam: deterministic sweep, one full turn per period.
    const beamAngle = ((now / T.beamPeriodS) * Math.PI * 2) % (Math.PI * 2);
    const dx = player.pos.x - T.anchor.x;
    const dz = player.pos.z - T.anchor.z;
    const dist = Math.hypot(dx, dz);
    const playerAngle = Math.atan2(dz, dx);
    const inBeam = dist <= T.beamRangeWu && Math.abs(angleDiff(playerAngle, beamAngle)) <= T.beamHalfAngleRad;

    if (scene.lastBeamAngle != null && inBeam && scene.inBeamLast) {
      // Continuous riding: accumulate the sweep the player stayed inside.
      scene.sweptRad += Math.abs(angleDiff(beamAngle, scene.lastBeamAngle));
    } else if (inBeam && !scene.inBeamLast) {
      // Entering the beam: start the count fresh.
      scene.sweptRad = 0;
    } else if (!inBeam && scene.inBeamLast && !scene.flashed) {
      // Falling out before the full turn resets the count honestly.
      if (scene.sweptRad < Math.PI * 2 - 0.15) scene.sweptRad = 0;
    }
    scene.inBeamLast = inBeam;
    scene.lastBeamAngle = beamAngle;

    if (scene.sweptRad >= Math.PI * 2 - 0.15) {
      scene.flashed = true;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl76KeeperNod = true;
      if (this.bus) {
        this.bus.emit(PL76_FLASHED_EVENT, { t: now });
        flashLamp(this.bus);
        scene.secondFlashAt = now + 0.45;
        this.bus.emit('toast', { text: 'Veil lighthouse flashes twice for you.', kind: 'good', ttl: 3.6 });
      }
    }
  },
});
