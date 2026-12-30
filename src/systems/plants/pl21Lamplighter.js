// PL-21 The lamplighter — Helios crescent. A skiff goes lamp to lamp along the crescent arc,
// lighting each, and stalls at the last high dark one it cannot reach. Fly up to the dark lamp
// yourself and it lights. Lazy-spawns ONLY inside the activation radius — the 47-A replay path
// never comes near, so zero spawns and zero RNG draws off-route.

import { laneEncounter, actor, inPilotsHands } from '../plantLane.js';
import { coast, steerTo } from '../plantMotion.js';

export const PL21_LAMP_LIT_EVENT = 'plants:pl21:lampLit';
export const PL21_DARK_REACHED_EVENT = 'plants:pl21:darkLampReached';
export const PL21_DARK_LIT_EVENT = 'plants:pl21:darkLampLit';

export const PL21_TUNING = Object.freeze({
  plId: 'pl21',
  anchor: { x: -1520, z: 1180 },
  activationRadiusWu: 620,
  lampCount: 5,
  lampSpacingWu: 110,
  darkLampOffset: { x: 40, z: -420 },
  darkLampRangeWu: 90,
  litIntervalS: 6,
  skiffSpeedWuS: 40,
});

const T = PL21_TUNING;

export const pl21Lamplighter = laneEncounter({
  name: 'plants21', site: { sectorId: 'sector_helios_prime', anchor: T.anchor, activationRadiusWu: T.activationRadiusWu },
  receipt: false,
  actors() {
    return {
      skiff: {
        type: 'ship', team: 0, mass: 26, radius: 7,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl21Lamplighter: true, nonHostile: true, scanLabel: 'LAMPLIGHTER' },
      },
      lamps: Array.from({ length: T.lampCount }, (_, i) => ({
        type: 'prop', mass: 0, radius: 5, collides: false, physicsBody: false,
        pos: { x: T.anchor.x + 60 + i * T.lampSpacingWu, z: T.anchor.z - i * 30 },
        vel: { x: 0, z: 0 },
        data: { pl21Lamp: true, lampIndex: i, lit: false, nonHostile: true },
      })),
      darkLamp: {
        type: 'prop', mass: 0, radius: 5, collides: false, physicsBody: false,
        pos: { x: T.anchor.x + T.darkLampOffset.x, z: T.anchor.z + T.darkLampOffset.z },
        vel: { x: 0, z: 0 },
        data: { pl21DarkLamp: true, lit: false, nonHostile: true, scanLabel: 'DARK LAMP' },
      },
    };
  },
  enter(scene, now) {
    scene.litIndex = 0;
    scene.nextLitAt = now + T.litIntervalS;
  },
  step(scene, state, player, dt, now) {
    const skiff = actor(state, scene.skiff);
    if (!skiff || skiff.alive === false) return;

    // Lamp to lamp on the rhythm; the skiff is alongside each one as it lights.
    if (!scene.stalled && now >= scene.nextLitAt && scene.litIndex < scene.lamps.length) {
      const lamp = actor(state, scene.lamps[scene.litIndex]);
      if (lamp && lamp.alive !== false && lamp.data) {
        lamp.data.lit = true;
        if (this.bus) this.bus.emit(PL21_LAMP_LIT_EVENT, { lampIndex: scene.litIndex, t: now });
        scene.litIndex++;
        scene.nextLitAt = now + T.litIntervalS;
      }
    }

    const darkLamp = actor(state, scene.darkLamp);
    const next = actor(state, scene.lamps[scene.litIndex]);
    if (inPilotsHands(state, skiff, now)) coast(skiff);
    else if (next?.pos) steerTo(skiff, next.pos.x, next.pos.z, T.skiffSpeedWuS);
    else if (darkLamp?.pos) steerTo(skiff, darkLamp.pos.x, darkLamp.pos.z + 60, T.skiffSpeedWuS);

    // The last one is too high. It hovers beneath and stalls.
    if (!scene.stalled && scene.litIndex >= scene.lamps.length && darkLamp && darkLamp.pos) {
      scene.stalled = true;
      if (this.bus) this.bus.emit(PL21_DARK_REACHED_EVENT, { skiffId: skiff.id, t: now });
    }

    // The player reaches the dark one.
    if (scene.stalled && darkLamp && darkLamp.alive !== false && darkLamp.pos && darkLamp.data && !darkLamp.data.lit) {
      if (Math.hypot(player.pos.x - darkLamp.pos.x, player.pos.z - darkLamp.pos.z) <= T.darkLampRangeWu) {
        darkLamp.data.lit = true;
        if (this.bus) {
          this.bus.emit(PL21_DARK_LIT_EVENT, { t: now });
          this.bus.emit('presentation:vfxCue', {
            id: 'plants.pl21.lampLit',
            lane: 'plants',
            pos: { x: darkLamp.pos.x, z: darkLamp.pos.z },
            particles: 10,
            lights: 1,
            magnitude: 1.2,
          });
          this.bus.emit('toast', { text: 'Last crescent lamp lit.', kind: 'good', ttl: 3.2 });
        }
      }
    }
  },
});
