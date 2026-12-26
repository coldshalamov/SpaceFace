// PL-22 The Slipway kids — three tiny skiffs race the 600 WU Slipway sprint in Helios. Beat their
// line and they fall in on your wing for a minute. Lose and the whole crescent hears about it
// on the band (Static PL-211). Lazy-spawns ONLY inside the activation radius — zero spawns and
// zero RNG draws on the 47-A replay path.

import { laneEncounter, actor, drift } from '../plantLane.js';
export const PL22_PLAYER_WON_EVENT = 'plants:pl22:playerWon';
export const PL22_KID_WON_EVENT = 'plants:pl22:kidWon';
export const PL211_RADIO_EVENT = 'plants:pl211:kidWonRace';

export const PL22_TUNING = Object.freeze({
  plId: 'pl22',
  anchor: { x: 1480, z: 1240 },
  activationRadiusWu: 620,
  sprintLengthWu: 600,
  joinRangeWu: 160,
  kidSpeedWuS: 88,
  escortDurationS: 60,
  settleRangeWu: 420,
});

const T = PL22_TUNING;

export const pl22SlipwayKids = laneEncounter({
  name: 'plants22', site: { sectorId: 'sector_helios_prime', anchor: T.anchor, activationRadiusWu: T.activationRadiusWu },
  receipt: false,
  needsVelocity: true,
  actors() {
    return {
      kids: Array.from({ length: 3 }, (_, i) => ({
        type: 'ship', team: 0, mass: 14, radius: 5,
        pos: { x: T.anchor.x, z: T.anchor.z - 24 + i * 24 }, vel: { x: 0, z: 0 },
        data: { pl22Kid: true, kidIndex: i, nonHostile: true, scanLabel: 'SLIPWAY KID' },
      })),
    };
  },
  step(scene, state, player, dt, now) {
    const finishX = T.anchor.x + T.sprintLengthWu;
    const kids = scene.kids.map(ref => actor(state, ref)).filter((k) => k && k.alive !== false);
    if (!kids.length) return;

    // Escort: the winner's minute on the player's wing.
    if (now < scene.escortUntil) {
      for (let i = 0; i < kids.length; i++) {
        const kid = kids[i];
        if (!kid.pos || !kid.vel) continue;
        const tx = player.pos.x - 30 - i * 14;
        const tz = player.pos.z + (i - 1) * 26;
        kid.vel.x += Math.max(-90 * dt, Math.min(90 * dt, (tx - kid.pos.x) * 1.6 * dt * 10));
        kid.vel.z += Math.max(-90 * dt, Math.min(90 * dt, (tz - kid.pos.z) * 1.6 * dt * 10));
        drift(kid, dt);
      }
      return;
    }

    // Joining the line: player at the start, slow, while the kids hold.
    if (!scene.racing && !scene.decided) {
      const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
      const atLine = Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) <= T.joinRangeWu;
      if (atLine && playerSpeed <= 30) {
        scene.racing = true;
        scene.raceStartAt = now;
        for (const kid of kids) if (kid.vel) kid.vel.x = T.kidSpeedWuS;
      }
      return;
    }

    if (!scene.racing || scene.decided) return;

    // Kids run the sprint.
    let firstKidAcross = null;
    for (const kid of kids) {
      if (!kid.pos || !kid.vel) continue;
      drift(kid, dt);
      if (firstKidAcross == null && kid.pos.x >= finishX) firstKidAcross = kid;
    }

    const playerAcross = player.pos.x >= finishX && player.pos.z >= T.anchor.z - 200 && player.pos.z <= T.anchor.z + 200;

    if (playerAcross && firstKidAcross == null) {
      scene.decided = true;
      scene.racing = false;
      scene.escortUntil = now + T.escortDurationS;
      if (this.bus) {
        this.bus.emit(PL22_PLAYER_WON_EVENT, { t: now, raceS: now - scene.raceStartAt });
        this.bus.emit('toast', { text: 'The Slipway kids fall in on your wing.', kind: 'good', ttl: 3.6 });
      }
    } else if (firstKidAcross != null && !playerAcross) {
      scene.decided = true;
      scene.racing = false;
      if (this.bus) {
        this.bus.emit(PL22_KID_WON_EVENT, { kidId: firstKidAcross.id, t: now });
        this.bus.emit(PL211_RADIO_EVENT, { kidId: firstKidAcross.id, t: now });
      }
    } else if (playerAcross && firstKidAcross != null) {
      // Same tick: the kid's nose decides it honestly — player must cross strictly first.
      scene.decided = true;
      scene.racing = false;
      if (this.bus) {
        this.bus.emit(PL22_KID_WON_EVENT, { kidId: firstKidAcross.id, t: now });
        this.bus.emit(PL211_RADIO_EVENT, { kidId: firstKidAcross.id, t: now });
      }
    }
  },
});
