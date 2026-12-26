// PL-90 Wrong turn — a very large hauler missed the lane and wedged itself diagonal
// across the gap. Shove its tail round or put the Line on it and the lane clears.

import { laneEncounter, actor } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep } from '../plantSupport.js';

export const PL90_CLEARED_EVENT = 'plants:pl90:cleared';

export const PL90_TUNING = Object.freeze({
  plId: 'pl90',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1180, z: -720 }, 'sector_ceres_belt')),
  sector: 'sector_ceres_belt',
  activationRadiusWu: 560,
  haulerMass: 420,
  tailSwingWu: 55,
  impactSpeedWuS: 10,
});

const T = PL90_TUNING;

export const pl90WrongTurn = laneEncounter({
  name: 'plants90', site: T,
  actors() {
    return {
      hauler: {
        type: 'ship', team: 0, mass: T.haulerMass, radius: 22, collides: true,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        rot: 0.8,
        data: { pl90WedgedHauler: true, nonHostile: true, tetherable: true, scanLabel: 'WEDGED HAULER', wedged: true },
      },
    };
  },
  enter(scene) {
    const hauler = actor(this.state, scene.hauler);
    if (!hauler) return;
    scene.tailHome = { x: hauler.pos.x - Math.cos(0.8) * 40, z: hauler.pos.z - Math.sin(0.8) * 40 };
  },
  bind(on, state) {
    on('physics:impact', (scene, p) => {
      if (scene.cleared || !scene.hauler) return;
      if (p.aId !== scene.hauler.id && p.bId !== scene.hauler.id) return;
      if (p.aId !== state.playerId && p.bId !== state.playerId) return;
      if ((p.preSolveClosingSpeed || 0) < T.impactSpeedWuS) return;
      scene.nudged = true;
    });
  },
  step(scene, state, player, dt, now) {
    if (scene.cleared) return;
    const hauler = actor(state, scene.hauler);
    if (!hauler || hauler.alive === false || !hauler.pos) return;

    // The Line counts as a shove when it is the player's rope on the hull.
    const attachments = (state.combat && state.combat.attachments && state.combat.attachments.byId) || {};
    let playerLatched = false;
    for (const key of Object.keys(attachments)) {
      const att = attachments[key];
      if (att && att.targetId === hauler.id && att.ownerId === state.playerId) { playerLatched = true; break; }
    }
    if (playerLatched) {
      // A latched haul swings the tail: integrate a slow deterministic swing.
      hauler.rot = (hauler.rot || 0) - dt * 0.35;
      scene.nudged = true;
    }
    if (!scene.nudged) return;

    // Tail position from the hull's rotation; enough swing and the gap is clear.
    const rot = hauler.rot != null ? hauler.rot : 0.8;
    const tailX = hauler.pos.x - Math.cos(rot) * 40;
    const tailZ = hauler.pos.z - Math.sin(rot) * 40;
    const swung = scene.tailHome ? Math.hypot(tailX - scene.tailHome.x, tailZ - scene.tailHome.z) : 0;
    const moved = scene.tailHome ? Math.hypot(hauler.pos.x - T.anchor.x, hauler.pos.z - T.anchor.z) : 0;
    if (swung >= T.tailSwingWu || moved >= T.tailSwingWu) {
      scene.cleared = keep(this);
      hauler.data.wedged = false;
      if (this.bus) {
        this.bus.emit(PL90_CLEARED_EVENT, { t: now });
        this.bus.emit('economy:grantCredits', { amount: 700, reason: 'plants:pl90:cleared' });
        this.bus.emit('toast', { text: 'Hauler swings free of the gap — lane clears.', kind: 'good', ttl: 4 });
      }
    }
  },
});
