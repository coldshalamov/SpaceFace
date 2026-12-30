// PL-29 The crate dice — two hulls opposite a tumbling crate in Sker, rolling it on a rhythm.
// Touch the roll and each one swears it was the other.

import { laneEncounter, actor } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { cruise } from '../plantMotion.js';

export const PL29_ROLL_EVENT = 'plants:pl29:roll';
export const PL29_BLAMED_EVENT = 'plants:pl29:blamedEachOther';

export const PL29_TUNING = Object.freeze({
  plId: 'pl29',
  cratePos: Object.freeze(sectorLocalToGlobalForSector({ x: 520, z: -580 }, 'sector_sker_haven')),
  activationRadiusWu: 520,
  rollRhythmS: 5,
  disturbMinSpeedWuS: 16,
});

const PL29_SECTOR = 'sector_sker_haven';

const T = PL29_TUNING;

export const pl29CrateDice = laneEncounter({
  name: 'plants29', site: { sectorId: PL29_SECTOR, anchor: T.cratePos, activationRadiusWu: T.activationRadiusWu },
  receipt: false,
  actors() {
    return {
      crate: {
        type: 'debris', mass: 20, radius: 7, collides: true,
        pos: { ...T.cratePos }, vel: { x: 0, z: 0 },
        data: { pl29Crate: true, tetherable: true, nonHostile: true, scanLabel: 'DICE CRATE' },
      },
      hulls: Array.from({ length: 2 }, (_, i) => ({
        type: 'ship', team: 0, mass: 45, radius: 9,
        pos: { x: T.cratePos.x + (i === 0 ? -90 : 90), z: T.cratePos.z },
        vel: { x: 0, z: 0 },
        data: { pl29Player: true, hullIndex: i, nonHostile: true, scanLabel: 'DICE PLAYER' },
      })),
    };
  },
  enter(scene, now) {
    scene.rollCount = 0;
    scene.nextRollAt = now + T.rollRhythmS;
  },
  bind(on, s) {
    for (const source of ['physics:impact', 'tether:whipImpact']) {
      on(source, (scene, p) => {
        if (scene.blamed || !actor(s, scene.crate)) return;
        let closing;
        if (source === 'tether:whipImpact') {
          // Only the player's own whip is recorded: the crate is the swung mass or what it struck.
          if (p.targetId !== scene.crate.id && p.victimId !== scene.crate.id) return;
          closing = Number(p.relSpeed) || 0;
        } else {
          if (p.aId !== scene.crate.id && p.bId !== scene.crate.id) return;
          const playerInvolved = String(p.aId) === String(s.playerId) || String(p.bId) === String(s.playerId);
          if (!playerInvolved) return;
          closing = Number(p.preSolveClosingSpeed) || 0;
        }
        if (closing < T.disturbMinSpeedWuS) return;
        scene.blamed = true;
        const now = Number.isFinite(s.simTime) ? s.simTime : 0;
        // Each hull shoves off at the other.
        if (s.entities) {
          const hulls = scene.hulls.map(ref => actor(s, ref)).filter((h) => h && h.alive !== false);
          if (hulls.length === 2) {
            cruise(hulls[0], 26, 0); cruise(hulls[1], -26, 0);
          }
        }
        if (this.bus) {
          this.bus.emit(PL29_BLAMED_EVENT, { crateId: scene.crate.id, source, t: now });
          this.bus.emit('toast', { text: '"Hey! You touched the roll!" — "Wasn\'t me!"', kind: 'info', ttl: 3.4 });
        }
      });
    }
  },
  step(scene, state, player, dt, now) {
    // The roll rhythm: the crate tumbles, the hulls watch the tumble.
    if (!scene.blamed && now >= scene.nextRollAt) {
      scene.nextRollAt = now + T.rollRhythmS;
      scene.rollCount++;
      const crate = actor(state, scene.crate);
      if (crate && crate.alive !== false) {
        cruise(crate, scene.rollCount % 2 === 0 ? 6 : -6, scene.rollCount % 3 === 0 ? 5 : -5);
      }
      if (this.bus) this.bus.emit(PL29_ROLL_EVENT, { roll: scene.rollCount, t: now });
    }
  },
});
