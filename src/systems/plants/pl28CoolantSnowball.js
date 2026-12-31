// PL-28 The coolant snowball fight — two Vesta coolant-crew skiffs on break, pelting each other
// with frozen lumps on a rhythm. Catch one and throw it back and you are in the fight. They aim
// at you now.

import { laneEncounter, laneSite, actor, spawnActor, playerThrew } from '../plantLane.js';
import { coast } from '../plantMotion.js';

export const PL28_JOINED_EVENT = 'plants:pl28:joinedFight';

export const PL28_TUNING = Object.freeze({
  plId: 'pl28',
  ...laneSite('sector_vesta_forge', -2900, 300, 560),
  skiffSpacingWu: 130,
  tossRhythmS: 4,
  lumpSpeedWuS: 55,
  lumpMaxAge: 8,
  hitRangeWu: 40,
});

const T = PL28_TUNING;

export const pl28CoolantSnowball = laneEncounter({
  name: 'plants28', site: T,
  receipt: false,
  actors() {
    return {
      skiffs: Array.from({ length: 2 }, (_, i) => ({
        type: 'ship', team: 0, mass: 22, radius: 6,
        pos: { x: T.anchor.x + (i === 0 ? -T.skiffSpacingWu / 2 : T.skiffSpacingWu / 2), z: T.anchor.z },
        vel: { x: 0, z: 0 },
        data: { pl28CoolantCrew: true, nonHostile: true, scanLabel: 'COOLANT CREW' },
      })),
    };
  },
  enter(scene, now) {
    scene.lumps = [];
    scene.tosserIndex = 0;
    scene.nextTossAt = now + T.tossRhythmS;
  },
  step(scene, state, player, dt, now) {
    const skiffs = scene.skiffs.map(ref => actor(state, ref)).filter((k) => k && k.alive !== false);
    if (skiffs.length < 2) return;

    // The toss rhythm: a lump arcs from one skiff at the other — or at the player, once you're in.
    if (now >= scene.nextTossAt && typeof this.helpers?.spawnEntity === 'function') {
      scene.nextTossAt = now + T.tossRhythmS;
      const tosser = skiffs[scene.tosserIndex % skiffs.length];
      scene.tosserIndex++;
      const target = scene.targetingPlayer ? player : skiffs[scene.tosserIndex % skiffs.length];
      if (tosser.pos && target.pos) {
        const dx = target.pos.x - tosser.pos.x;
        const dz = target.pos.z - tosser.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        const lump = spawnActor(this, {
          type: 'debris', mass: 5, radius: 3, collides: true,
          pos: { x: tosser.pos.x, z: tosser.pos.z },
          vel: { x: (dx / d) * T.lumpSpeedWuS, z: (dz / d) * T.lumpSpeedWuS },
          data: { pl28Lump: true, tetherable: true, nonHostile: true, bornAt: now, pl28thrownByPlayer: false },
        });
        if (lump) scene.lumps.push(lump);
      }
    }

    // Lumps fly, age out, and — if the player sends one back — change the game.
    for (const ref of [...scene.lumps]) {
      const lump = actor(state, ref);
      if (!lump || lump.alive === false) { scene.lumps.splice(scene.lumps.indexOf(ref), 1); continue; }
      if (!lump.pos || !lump.vel) continue;
      coast(lump);
      if (now - (Number(lump.data && lump.data.bornAt) || 0) > T.lumpMaxAge) {
        lump.alive = false;
        scene.lumps.splice(scene.lumps.indexOf(ref), 1);
        continue;
      }
      if (!scene.targetingPlayer) {
        if (lump.data?.pl28thrownByPlayer === true || playerThrew(state, lump, now)) {
          const lumpSpeed = Math.hypot(lump.vel.x || 0, lump.vel.z || 0);
          for (const skiff of skiffs) {
            if (!skiff.pos) continue;
            if (lumpSpeed >= 20 && Math.hypot(lump.pos.x - skiff.pos.x, lump.pos.z - skiff.pos.z) <= T.hitRangeWu) {
              scene.targetingPlayer = true;
              lump.alive = false;
              if (this.bus) {
                this.bus.emit(PL28_JOINED_EVENT, { t: now });
                this.bus.emit('toast', { text: "Coolant crew grins — you're in the fight now.", kind: 'good', ttl: 3.4 });
              }
              break;
            }
          }
        }
      }
    }
  },
});
